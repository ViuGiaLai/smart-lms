import type { CourseActivity, Enrollment } from '@/types'

export const activityLabels = {
  resume: 'Đang làm', study: 'Chưa học xong', open: 'Còn thời gian', late: 'Còn hạn nộp muộn',
  upcoming: 'Chưa mở', pending: 'Đang chờ chấm', finalizing: 'Đang ghi nhận bài nộp',
  closed: 'Đã hết hạn', exhausted: 'Đã hết lượt', unavailable: 'Chưa có câu hỏi',
  unpublished: 'Chờ công bố điểm', published: 'Đã công bố', done: 'Đã hoàn tất',
}

export function activityHint(item: CourseActivity) {
  const availability = item.availability
  if (!availability || availability === 'done') return ''
  const time = item.actionAt && new Date(item.actionAt)
  const prefix = availability === 'upcoming' ? 'Mở lúc' : 'Hạn'
  const when = time && Number.isFinite(time.getTime()) ? prefix + ' ' +
    time.toLocaleString('vi-VN', {hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric'}) : ''
  const attempts = item.maxAttempts ? ' · Đã nộp ' + (item.attempts ?? 0) + '/' + item.maxAttempts + ' lượt' : ''
  if (availability === 'open') return (when || (item.kind === 'assignment' ? 'Không đặt hạn nộp' : 'Đang mở')) + attempts
  return [activityLabels[availability], when].filter(Boolean).join(' · ') + attempts
}

export function activityLink(item: CourseActivity, course: string) {
  const result = '/results?quiz=' + item.id
  if (item.kind === 'lesson') return {label:'Học tiếp', href:'/courses/'+course+'/learn?lessonId='+item.id}
  if (item.kind === 'class') return {label:'Xem bảng điểm', href:'/classes/'+item.id+'#gradebook'}
  if (item.kind === 'assignment') {
    const label = item.availability === 'closed' ? 'Xem bài tập' : item.availability === 'late' ? 'Nộp muộn'
      : item.state === 'missing' ? 'Làm bài tập' : 'Xem bài nộp'
    return {label, href:'/courses/'+course+'?assignment='+item.id+'#assignments'}
  }
  if (item.state === 'pending' || item.state === 'passed' || item.availability === 'exhausted' ||
    (item.availability === 'closed' && item.attempts)) return {label:'Xem kết quả', href:result}
  if (item.availability === 'upcoming' && item.actionAt) {
    const date = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(item.actionAt))
    return {label:'Xem lịch', href:'/calendar?date='+date}
  }
  if (['finalizing','closed','unavailable'].includes(item.availability ?? '')) return null
  return {label:item.availability === 'resume' ? 'Tiếp tục thi' : item.state === 'failed' ? 'Làm lại' : 'Làm kiểm tra',
    href:'/quiz/'+item.id+'?courseId='+course}
}

export function studyAction({courseId, outcome, progress, resumeLesson}: Pick<Enrollment, 'courseId' | 'outcome' | 'progress' | 'resumeLesson'>) {
  const summary = '/certificates/'+courseId
  const item = outcome?.nextActivity
  if (outcome?.isComplete) {
    return {href:summary, label:outcome.isEligible ? 'Chứng nhận' : 'Xem kết quả', hint:'Đã hoàn thành khóa học'}
  }
  if (resumeLesson && !resumeLesson.completed && (!item || item.kind === 'lesson')) {
    return {
      href: '/courses/'+courseId+'/learn?lessonId='+resumeLesson.id,
      label: resumeLesson.position ? 'Tiếp tục từ ' + videoTime(resumeLesson.position) : progress > 0 ? 'Học bài tiếp theo' : 'Bắt đầu học',
      hint: lessonPath(resumeLesson),
    }
  }
  if (item) {
    const link = activityLink(item, courseId)
    return {...(link ?? {label:'Xem điều kiện', href:summary}), hint:item.title + ' · ' + activityHint(item)}
  }
  if (progress >= 100) return {href:summary, label:'Xem điều kiện', hint:outcome?.reasons[0] || 'Đã học xong các bài bắt buộc'}
  return {href:'/courses/'+courseId+'/learn', label:progress > 0 ? 'Tiếp tục học' : 'Bắt đầu học', hint:''}
}

export function videoTime(seconds: number) {
  const n = Math.floor(Math.max(0,seconds))
  const parts = [Math.floor(n/60)%60, n%60]
  if (n >= 3600) parts.unshift(Math.floor(n/3600))
  return parts.map(part => String(part).padStart(2,'0')).join(':')
}

export function lessonPath(lesson: NonNullable<Enrollment['resumeLesson']>) {
  return [lesson.section, 'Bài '+lesson.number+' · '+lesson.title].filter(Boolean).join(' / ')
}

export function lastStudy(value?:string|null) {
  if (!value || !Number.isFinite(Date.parse(value))) return ''
  return new Date(value).toLocaleString('vi-VN',{hour:'2-digit', minute:'2-digit', day:'2-digit',month:'2-digit',year:'numeric'})
}
