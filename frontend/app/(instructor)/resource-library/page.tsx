'use client'

import { ActionFeedback, EditorDialog, Reveal } from '@/components/ui/workspace-action'
import { FilterWorkspace } from '@/components/layout/FilterWorkspace'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { apiMessage, fieldClass } from '@/components/account/AcademicSelect'
import { TeachingCourseSelect, useTeachingCurriculum, type CourseChoice } from '@/components/course/TeachingCourseSelect'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

const endpoint = '/api/v1/library'
const panel = 'space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5'
const accepted = '.pdf,.docx,.pptx'
type Version = { version: number; filename: string; size_bytes: number; created_at: string }
type Asset = Version & { id: number; title: string; shared: boolean; archived: boolean; can_edit: boolean }
type Page<T> = { data: T[]; nextBefore: number | null }

export default function ResourceLibrary() {
  const { user } = useAuth()
  const cache = useQueryClient()
  const [term, setTerm] = useState('')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [upload, setUpload] = useState<Asset | 'new'>()
  const [history, setHistory] = useState<number>()
  const [attachment, setAttachment] = useState<{ asset: Asset; version: number }>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [archive, setArchive] = useState<number>()
  const list = useInfiniteQuery({
    queryKey: ['library', user?.id, kind, q], initialPageParam: null as number | null,
    enabled: Boolean(user && user.role !== 'student'),
    queryFn: async ({ pageParam }) => (await api.get<Page<Asset>>(endpoint, { params: { q, kind: kind || undefined, before: pageParam } })).data,
    getNextPageParam: (page) => page.nextBefore,
  })
  const assets = list.data?.pages.flatMap((page) => page.data) ?? []
  async function reload() {
    await Promise.all([cache.invalidateQueries({ queryKey: ['library'] }), cache.invalidateQueries({ queryKey: ['library-versions'] })])
  }
  async function update(asset: Asset, shared: boolean, archived: boolean) {
    setBusy(true); setError(''); setNotice('')
    try {
      await api.patch(`${endpoint}/${asset.id}`, { shared, archived })
      setArchive(undefined); setNotice('Đã lưu trạng thái học liệu.'); await reload()
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }

  return <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title="Kho học liệu dùng chung" description="Tải tài liệu một lần, chọn phiên bản và gắn vào nhiều bài học." />
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => { setNotice(''); setUpload('new') }}>Tải học liệu</Button>
      <Button asChild variant="outline"><Link href="/instructor/materials">Học liệu trong bài</Link></Button>
      <Button asChild variant="outline"><Link href="/youtube-import">Nhập YouTube</Link></Button>
    </div>
    {notice && <ActionFeedback message={notice} />}
    {error && <ActionFeedback error message={error} />}
    {upload && <UploadAsset key={upload === 'new' ? 'new' : upload.id} asset={upload === 'new' ? undefined : upload}
      cancel={() => setUpload(undefined)} saved={async () => {
        setUpload(undefined); setNotice('Đã lưu phiên bản học liệu.'); await reload()
      }} />}
    {attachment && <AttachAsset key={`${attachment.asset.id}-${attachment.version}`} {...attachment}
      cancel={() => setAttachment(undefined)} saved={() => {
        setAttachment(undefined); setNotice('Đã gắn học liệu. Worker sẽ xử lý nội dung cho Gia sư AI.')
      }} />}
      <FilterWorkspace filters={<>
      <form className="grid items-end gap-3 md:grid-cols-[minmax(0,24rem)_10rem_auto] md:justify-start" onSubmit={(event) => { event.preventDefault(); setQ(term.trim()) }}>
        <label className="grow space-y-1 text-sm font-medium">Tên học liệu<input type="search" className={fieldClass} maxLength={120} value={term}
          onChange={(event) => { setTerm(event.target.value); if (!event.target.value) setQ('') }} /></label>
        <label className="space-y-1 text-sm font-medium">Định dạng<select className={fieldClass} value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="">Tất cả</option><option value="pdf">PDF</option><option value="docx">DOCX</option><option value="pptx">PPTX</option>
        </select></label>
        <Button variant="outline">Tìm</Button>
      </form>
      </>}>
      <section className={panel}>
      {list.isPending && <p role="status">Đang tải học liệu…</p>}
      {list.isError && <ErrorState message={apiMessage(list.error)} actionLabel="Tải lại" onAction={() => void list.refetch()} />}
      {list.data && !assets.length && <p className="text-sm text-muted-foreground">Chưa có học liệu phù hợp.</p>}
      <ul className="divide-y divide-border">{assets.map((asset) => <li className="space-y-2 py-4" key={asset.id}>
        <h2 className="break-words font-semibold">{asset.title}</h2>
        <p className="break-words text-sm text-muted-foreground">{asset.filename} · Phiên bản {asset.version} · {(asset.size_bytes / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} MB · {asset.archived ? 'Lưu trữ' : asset.shared ? 'Dùng chung' : 'Riêng tư'}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" aria-expanded={history === asset.id} onClick={() => setHistory(history === asset.id ? undefined : asset.id)}>Xem phiên bản</Button>
          {!asset.archived && <Button size="sm" variant="outline" onClick={() => { setNotice(''); setAttachment({ asset, version: asset.version }) }}>Gắn vào bài</Button>}
          {asset.can_edit && <>
            <Button size="sm" variant="ghost" onClick={() => { setNotice(''); setUpload(asset) }}>Tải phiên bản mới</Button>
            <Button size="sm" variant="ghost" disabled={busy || asset.archived} onClick={() => void update(asset, !asset.shared, false)}>{asset.shared ? 'Ngừng chia sẻ' : 'Chia sẻ với giảng viên'}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => asset.archived ? void update(asset, asset.shared, false) : setArchive(asset.id)}>{asset.archived ? 'Khôi phục' : 'Lưu trữ'}</Button>
          </>}
        </div>
        {archive === asset.id && <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Ngừng gắn mới. Các bài đã gắn vẫn giữ phiên bản hiện tại.</span>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void update(asset, asset.shared, true)}>Xác nhận lưu trữ</Button>
          <Button size="sm" variant="ghost" onClick={() => setArchive(undefined)}>Hủy</Button>
        </div>}
        {history === asset.id && <Reveal><AssetHistory asset={asset} onAttach={(version) => setAttachment({ asset, version })} /></Reveal>}
      </li>)}</ul>
      {list.hasNextPage && <Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Tải thêm</Button>}
    </section>
      </FilterWorkspace>
  </div>
}

function UploadAsset({ asset, cancel, saved }: { asset?: Asset; cancel: () => void; saved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const file = form.get('file')
      if (!(file instanceof File) || !file.size || file.size > 50 * 1024 * 1024) {
        setError('Chọn tệp có dung lượng từ 1 byte đến 50 MB.'); return
      }
      await api.post(asset ? `${endpoint}/${asset.id}/versions` : endpoint, form, { headers: { 'Content-Type': 'multipart/form-data' } })
      await saved()
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }
  return <EditorDialog busy={busy} close={cancel} title={asset ? 'Tải phiên bản mới · ' + asset.title : 'Học liệu mới'}>
    <form className="space-y-4" onSubmit={submit}>
    {!asset && <label className="block space-y-1 text-sm font-medium">Tên học liệu<input name="title" className={fieldClass} required minLength={2} maxLength={180} /></label>}
    <label className="block space-y-1 text-sm font-medium">Tệp PDF, DOCX hoặc PPTX (tối đa 50 MB)
      <input name="file" type="file" className={fieldClass} accept={accepted} required /></label>
    {asset && <p className="text-sm text-muted-foreground">Các bài đã gắn vẫn dùng phiên bản cũ. Gỡ học liệu cũ trong bài và gắn bản mới khi sẵn sàng cập nhật.</p>}
    {error && <ErrorState message={error} />}
    <div className="flex gap-2"><Button disabled={busy}>{busy ? 'Đang tải lên…' : 'Lưu học liệu'}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={cancel}>Hủy</Button></div>
    </form>
  </EditorDialog>
}

function AssetHistory({ asset, onAttach }: { asset: Asset; onAttach: (version: number) => void }) {
  const { user } = useAuth()
  const [error, setError] = useState('')
  const [download, setDownload] = useState<{ version: number; url: string }>()
  const history = useInfiniteQuery({
    queryKey: ['library-versions', user?.id, asset.id], initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => (await api.get<Page<Version>>(`${endpoint}/${asset.id}/versions`, { params: { before: pageParam } })).data,
    getNextPageParam: (page) => page.nextBefore,
  })
  return <div className="space-y-2 rounded-md bg-muted p-3 text-sm">
    {history.isPending && <p role="status">Đang tải phiên bản…</p>}
    {history.isError && <ErrorState message={apiMessage(history.error)} />}
    {error && <ErrorState message={error} />}
    {history.data?.pages.flatMap((page) => page.data).map((version) => <div key={version.version} className="flex flex-wrap items-center gap-2">
      <span className="break-all">Phiên bản {version.version} · {version.filename}</span>
      <Button size="sm" variant="outline" onClick={async () => {
        setError(''); setDownload(undefined)
        try {
          const { data } = await api.get<{ url: string }>(`${endpoint}/${asset.id}/versions/${version.version}/download`)
          setDownload({ version: version.version, url: data.url })
        } catch (error) { setError(apiMessage(error)) }
      }}>Lấy liên kết</Button>
      {download?.version === version.version && <a href={download.url} target="_blank" rel="noreferrer" className="font-medium underline">Mở tài liệu</a>}
      {!asset.archived && version.version !== asset.version && <Button size="sm" variant="ghost" onClick={() => onAttach(version.version)}>Gắn phiên bản này</Button>}
    </div>)}
    {history.hasNextPage && <Button size="sm" variant="outline" onClick={() => void history.fetchNextPage()}>Tải thêm phiên bản</Button>}
  </div>
}

function AttachAsset({ asset, version, cancel, saved }: { asset: Asset; version: number; cancel: () => void; saved: () => void }) {
  const [course, setCourse] = useState<CourseChoice>()
  const [lesson, setLesson] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const curriculum = useTeachingCurriculum(course?.id)
  return <EditorDialog busy={busy} close={cancel} title={'Gắn ' + asset.title + ' · phiên bản ' + version}>
    <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      await api.post(`${endpoint}/${asset.id}/attachments`, { version, course_id: Number(course?.id), lesson_id: Number(lesson) })
      saved()
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }}>
    <TeachingCourseSelect value={course} onChange={(picked) => { setCourse(picked); setLesson('') }} />
    <label className="block space-y-1 text-sm font-medium">Bài học
      <select className={fieldClass} required disabled={!course || curriculum.isFetching || curriculum.isError} value={lesson} onChange={(event) => setLesson(event.target.value)}>
        <option value="">Chọn bài học</option>
        {curriculum.data?.lessons.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
      </select>
    </label>
    {curriculum.isError && <ErrorState message={apiMessage(curriculum.error)} actionLabel="Tải lại bài học" onAction={() => void curriculum.refetch()} />}
    {error && <ErrorState message={error} />}
    <div className="flex gap-2"><Button disabled={!course || !lesson || busy}>Gắn học liệu</Button>
      <Button type="button" variant="outline" onClick={cancel} disabled={busy}>Hủy</Button></div>
    </form>
  </EditorDialog>
}
