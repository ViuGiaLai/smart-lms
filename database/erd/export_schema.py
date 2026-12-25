"""Run with backend venv. Reads PostgreSQL catalogs only."""
import asyncio
import re
import sys
from pathlib import Path
from collections import defaultdict
from sqlalchemy import text

root = Path(__file__).resolve().parent
sys.path.insert(0, str(root.parents[1] / "backend"))
from app.core.database import engine


async def read_catalog():
    async with engine.begin() as c:
        await c.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        async def rows(sql):
            return (await c.execute(text(sql))).all()
        columns = await rows("""
            SELECT t.relname, a.attname, format_type(a.atttypid,a.atttypmod),
                   a.attnotnull, pg_get_expr(d.adbin,d.adrelid)
            FROM pg_class t JOIN pg_attribute a ON t.oid=a.attrelid
            LEFT JOIN pg_attrdef d ON d.adrelid=t.oid AND d.adnum=a.attnum
            WHERE t.relnamespace='public'::regnamespace AND t.relkind='r'
              AND a.attnum>0 AND NOT a.attisdropped ORDER BY 1,a.attnum""")
        constraints = await rows("""
            SELECT conrelid::regclass::text, conname, contype::text, pg_get_constraintdef(oid),
              ARRAY(SELECT attname FROM unnest(conkey) k JOIN pg_attribute ON attnum=k AND attrelid=conrelid),
              confrelid::regclass::text,
              ARRAY(SELECT attname FROM unnest(confkey) k JOIN pg_attribute ON attnum=k AND attrelid=confrelid),
              confdeltype::text,confupdtype::text
            FROM pg_constraint WHERE connamespace='public'::regnamespace
            ORDER BY 1,2""")
        enums = await rows("""SELECT typname,array_agg(enumlabel ORDER BY enumsortorder)
            FROM pg_type JOIN pg_enum ON enumtypid=pg_type.oid
            WHERE typnamespace='public'::regnamespace AND EXISTS (SELECT FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE a.atttypid=pg_type.oid AND c.relnamespace='public'::regnamespace AND c.relkind='r') GROUP BY typname ORDER BY 1""")
        indexes = await rows("""SELECT pg_get_indexdef(indexrelid) FROM pg_index i JOIN pg_class t ON t.oid=i.indrelid
            WHERE t.relnamespace='public'::regnamespace AND NOT EXISTS
            (SELECT 1 FROM pg_constraint WHERE conindid=indexrelid AND contype IN ('p','u','x')) ORDER BY 1""")
        sequences = await rows("""SELECT s.relname,t.relname,a.attname,format_type(q.seqtypid,NULL)
            FROM pg_class s JOIN pg_sequence q ON q.seqrelid=s.oid JOIN pg_depend d ON d.objid=s.oid AND d.classid='pg_class'::regclass
            JOIN pg_class t ON d.refobjid=t.oid JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=d.refobjsubid
            WHERE s.relnamespace='public'::regnamespace AND d.deptype='a' ORDER BY 1""")
    return columns, constraints, enums, indexes, sequences


async def main():
    try:
        columns, constraints, enums, indexes, sequences = await read_catalog()
    finally:
        await engine.dispose()
    tables = defaultdict(list)
    for name,col,typ,nn,default in columns:
        tables[name].append((col,typ,nn,default))
    sql = ["-- Structural snapshot only. Use Alembic for installation.", "CREATE EXTENSION IF NOT EXISTS vector;"]
    dbml = []
    for name,labels in enums:
        sql.append(f"CREATE TYPE {name} AS ENUM ({', '.join(map(repr,labels))});")
        dbml.append(f"Enum {name} {{\n"+''.join(f'  "{v}"\n' for v in labels)+'}')
    for seq,_,_,typ in sequences:
        sql.append(f'CREATE SEQUENCE "{seq}" AS {typ};')
    keys = defaultdict(list)
    refs = []
    action = dict(a='no action',r='restrict',c='cascade',n='set null',d='set default')
    for table,key,kind,definition,cols,target,remote,delete,update in constraints:
        if kind in ('p','u'):
            keys[table].append((cols,kind))
        if kind=='f':
            assert len(cols)==len(remote)==1 and target in tables
            refs.append((table,cols[0],target,remote[0],delete,update))
    for table,fields in tables.items():
        lines=[]
        for col,typ,nn,default in fields:
            lines.append(f'  "{col}" {typ}'+(' DEFAULT '+default if default else '')+(' NOT NULL' if nn else ''))
        sql.append(f'CREATE TABLE "{table}" (\n'+',\n'.join(lines)+'\n);')
    for seq,t,col,_ in sequences:
        sql.append(f'ALTER SEQUENCE "{seq}" OWNED BY "{t}"."{col}";')
    for fk in [False,True]:
        for t,k,kind,definition,*_ in constraints:
            if (kind=='f')==fk:
                sql.append(f'ALTER TABLE "{t}" ADD CONSTRAINT "{k}" {definition};')
    sql.extend(idx+';' for idx, in indexes)
    (root/'schema.sql').write_text('\n'.join(sql)+'\n',encoding='utf8')
    for idx, in indexes:
        match = re.fullmatch(r'CREATE UNIQUE INDEX \w+ ON public\.(\w+) USING btree \((\w+)\)',idx)
        if match:
            keys[match[1]].append(([match[2]],'u'))
    groups = {
        '01_user_auth': ('Tài khoản và hồ sơ','users user_avatar_objects password_reset_tokens email_changes profile_change_requests academic_catalog academic_profiles academic_profile_topics education_levels'),
        '02_course_structure': ('Khóa học và ghi danh','courses course_sections lessons lesson_materials learning_categories enrollments enrollment_requests course_reviews lesson_reviews course_certificates'),
        '03_learning_activity': ('Lớp học và tiến độ','course_classes class_memberships class_meetings meeting_attendance progress learning_events'),
        '04_quiz_assessment': ('Đánh giá và bảng điểm','assignments assignment_submissions quizzes quiz_questions quiz_submissions quiz_sessions bank_questions bank_question_versions essay_gradings class_grade_policies class_grade_appeals class_grade_exemptions published_class_grades'),
        '05_ai_features': ('Gia sư và ôn tập','chat_messages chat_frames ai_message_feedback ai_usage_logs document_chunks student_topic_mastery study_cards study_prompts study_sources card_sets card_set_saves card_set_progress'),
        '06_operations': ('Thư viện và vận hành','library_assets library_versions support_tickets notifications audit_logs alembic_version'),
    }
    all_names=[n for _,names in groups.values() for n in names.split()]
    assert sorted(all_names)==sorted(tables), set(tables)^set(all_names)
    for stem,(title,names) in dict(groups,schema=('Smart LMS', ' '.join(tables))).items():
        main_tables=names.split()
        edges=[r for r in refs if r[0] in main_tables]
        others=sorted({r[2] for r in edges}-set(main_tables))
        data=dbml.copy()
        diagram=['@startuml','hide circle','hide methods','skinparam shadowing false','skinparam nodesep 55','skinparam classBackgroundColor #EFF6FF','skinparam classBorderColor #34598A','skinparam ArrowColor #526782','title '+title+' • Khóa và quan hệ']
        for t in main_tables+others:
            fields=[f'Table {t} {{']
            diagram.append(f'entity "{t}" as t_{t} '+('#FDF0D6 ' if t in others else '')+'{')
            for col,typ,nn,default in tables[t]:
                tags=['not null'] if nn else []
                if default:
                    tags.append('increment' if default.startswith('nextval(') else 'default: `'+default+'`')
                fields.append(f'  "{col}" "{typ}"'+(' ['+', '.join(tags)+']' if tags else ''))
                labels=[('PK' if k=='p' else 'UQ') for cols,k in keys[t] if col in cols]
                if any(r[:2]==(t,col) for r in refs):
                    labels.append('FK')
                if labels or col in ('name','title','status','role','expires_at'):
                    diagram.append('  '+('* ' if nn else '')+col+'  '+','.join(labels))
            fields.append('  indexes {')
            for cols,k in keys[t]:
                spec=', '.join(f'"{x}"' for x in cols)
                fields.append('    '+(spec if len(cols)==1 else '('+spec+')')+(' [pk]' if k=='p' else ' [unique]'))
            data.append('\n'.join(fields+['  }','}']))
            diagram.append('}')
        for t,col,parent,pcol,d,u in edges:
            unique=any(cols==[col] for cols,_ in keys[t])
            required=next(nn for name,_,nn,_ in tables[t] if name==col)
            data.append(f'Ref: {t}."{col}" '+('-' if unique else '>')+f' {parent}."{pcol}" [delete: {action[d]}, update: {action[u]}]')
            diagram.append(f't_{parent} '+('||' if required else '|o')+'--'+('o|' if unique else 'o{')+f' t_{t} : {col}')
        (root/(stem+'.dbml')).write_text('\n\n'.join(data)+'\n',encoding='utf8')
        if stem!='schema':
            (root/(stem+'.puml')).write_text('\n'.join(diagram+['@enduml','']),encoding='utf8')
    print(len(tables),len(columns),len(refs),len(indexes),len(sequences))


if __name__ == '__main__':
    asyncio.run(main())
