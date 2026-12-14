'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { useAuth, type AuthUser } from '@/lib/auth-context'
import { UserAvatar } from '@/components/layout/AccountActions'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { AcademicSelect, apiMessage, catalogParents, fieldClass, type CatalogItem, type CatalogKind } from './AcademicSelect'

const PROFILE_URL = '/api/v1/auth/profile'
const AVATAR_URL = '/api/v1/auth/avatar'
const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

export const academicLabels = {
  organization_id: 'Trường hoặc tổ chức đào tạo', faculty_id: 'Khoa', department_id: 'Bộ môn',
  major_id: 'Ngành học', title_id: 'Học hàm', degree_id: 'Học vị', admission_year_id: 'Khóa tuyển sinh',
  student_group_id: 'Lớp sinh hoạt',
}
type AcademicKey = keyof typeof academicLabels
type AcademicValues = Record<AcademicKey, number | null>
type ProfileData = AuthUser & {
  profile: { bio?: string; learning_goal?: string; university?: string; field?: string }
  academic: AcademicValues
  specialization_ids: number[]
  catalog_items: CatalogItem[]
  institutional_code: string | null
  verified_at: string | null
  is_public: boolean
  createdAt: string
  latest_request: { status: 'pending' | 'approved' | 'rejected'; note?: string } | null
}
const childFields: Partial<Record<AcademicKey, AcademicKey[]>> = {
  organization_id: ['faculty_id', 'department_id', 'major_id', 'student_group_id'],
  faculty_id: ['department_id', 'major_id', 'student_group_id'],
  major_id: ['student_group_id'],
}
const sectionClass = 'space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5'

function AvatarEditor({ user }: { user: AuthUser }) {
  const { refreshUser } = useAuth()
  const [file, setFile] = useState<File>()
  const [preview, setPreview] = useState<string>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  useEffect(() => {
    if (!file) { setPreview(undefined); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function pick(next?: File) {
    if (!next || busy) return
    setError('')
    setNotice('')
    setConfirmRemove(false)
    setFile(undefined)
    if (!imageTypes.includes(next.type)) { setError('Chọn ảnh JPG, PNG hoặc WebP.'); return }
    if (next.size > 5 * 1024 * 1024) { setError('Ảnh đại diện tối đa 5 MB.'); return }
    setFile(next)
  }

  async function save(next?: File) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      let avatarUrl: string | undefined
      if (next) {
        const body = new FormData()
        body.set('file', next)
        const { data } = await api.post<{ avatarUrl: string }>(AVATAR_URL, body, { headers: { 'Content-Type': 'multipart/form-data' } })
        avatarUrl = data.avatarUrl
      } else {
        await api.delete(AVATAR_URL)
      }
      setFile(undefined)
      setConfirmRemove(false)
      await refreshUser({ avatarUrl })
      setNotice(next ? 'Đã cập nhật ảnh đại diện.' : 'Đã xóa ảnh đại diện.')
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }

  return <section className={sectionClass} aria-labelledby="avatar-heading">
    <h2 id="avatar-heading" className="font-semibold">Ảnh đại diện</h2>
    <div className="flex items-center gap-3">
      <UserAvatar user={{ ...user, avatarUrl: preview ?? user.avatarUrl }} className="h-16 w-16" />
      <div className="min-w-0 space-y-0.5">
        <p className="break-words font-medium">{user.fullName || user.name}</p>
        <p className="break-all text-sm text-muted-foreground">{user.email}</p>
      </div>
    </div>
    <label className="block cursor-pointer rounded-lg border border-dashed border-input p-3 text-sm font-medium hover:bg-muted focus-within:ring-2 focus-within:ring-ring"
      onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); pick(event.dataTransfer.files[0]) }}>
      {file ? <span className="break-all">Đã chọn {file.name}</span> : 'Chọn hoặc kéo thả ảnh vào đây'}
      <span className="mt-1 block text-xs font-normal text-muted-foreground">JPG, PNG, WebP · tối đa 5 MB</span>
      <input type="file" className="sr-only" accept={imageTypes.join(',')} disabled={busy}
        onChange={(event) => { pick(event.target.files?.[0]); event.target.value = '' }} />
    </label>
    {error && <ErrorState message={error} />}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {file ? <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" disabled={busy} onClick={() => void save(file)}>{busy ? 'Đang tải ảnh…' : 'Lưu ảnh'}</Button>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setFile(undefined)}>Hủy chọn ảnh</Button>
    </div> : user.avatarUrl && (
      confirmRemove ? <div role="group" aria-label="Xác nhận xóa ảnh" className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => void save()}>Xác nhận xóa</Button>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirmRemove(false)}>Hủy</Button>
      </div> : <Button type="button" variant="outline" size="sm" onClick={() => setConfirmRemove(true)}>Xóa ảnh</Button>
    )}
  </section>
}

export function Profile() {
  const { user, refreshUser } = useAuth()
  const query = useQuery({
    queryKey: ['academic-profile', user?.id],
    enabled: Boolean(user),
    queryFn: async () => (await api.get<{ data: ProfileData }>(PROFILE_URL)).data.data,
  })
  if (!user || query.isPending) return <p role="status">Đang tải hồ sơ…</p>
  if (query.isError && !query.data) return <ErrorState message={apiMessage(query.error)} actionLabel="Tải lại" onAction={() => void query.refetch()} />
  if (!query.data) return null
  return <div className="grid items-start gap-4 lg:grid-cols-[minmax(16rem,21rem)_minmax(0,1fr)]">
    <AvatarEditor user={user} />
    <ProfileForm key={user.id} initial={query.data} onSaved={async () => { await Promise.all([query.refetch(), refreshUser()]) }} />
  </div>
}

function ProfileForm({ initial, onSaved }: { initial: ProfileData; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(initial.name ?? '')
  const [bio, setBio] = useState(initial.profile.bio ?? '')
  const [goal, setGoal] = useState(initial.profile.learning_goal ?? '')
  const [academic, setAcademic] = useState(initial.academic)
  const [topics, setTopics] = useState(initial.specialization_ids)
  const [items, setItems] = useState(() => new Map(initial.catalog_items.map((item) => [item.id, item])))
  const [isPublic, setIsPublic] = useState(initial.is_public)
  const [proposing, setProposing] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const instructor = initial.role === 'instructor'
  const student = initial.role === 'student'
  const operationalProfile = instructor || student
  const pending = initial.latest_request?.status === 'pending'
  const locked = Boolean(initial.verified_at || pending)
  const topicLabel = instructor ? 'Chuyên môn giảng dạy' : 'Lĩnh vực quan tâm'
  const fields: AcademicKey[] = instructor
    ? ['organization_id', 'faculty_id', 'department_id', 'title_id', 'degree_id']
    : ['organization_id', 'faculty_id', 'major_id', 'admission_year_id', 'student_group_id']

  useEffect(() => {
    if (!locked || proposing) return
    setAcademic(initial.academic)
    setItems((previous) => {
      const updated = new Map(previous)
      for (const item of initial.catalog_items) updated.set(item.id, item)
      return updated
    })
  }, [initial.academic, initial.catalog_items, locked, proposing])

  function reset() {
    setName(initial.name ?? '')
    setBio(initial.profile.bio ?? '')
    setGoal(initial.profile.learning_goal ?? '')
    setAcademic(initial.academic)
    setTopics(initial.specialization_ids)
    setIsPublic(initial.is_public)
    setItems(new Map(initial.catalog_items.map((item) => [item.id, item])))
    setProposing(false)
    setReason('')
    setError('')
    setNotice('')
  }

  function catalogField(key: AcademicKey) {
    const kind = key.replace(/_id$/, '') as CatalogKind
    const parent = catalogParents[kind]
    const parentId = parent ? academic[`${parent}_id` as AcademicKey] : undefined
    return <AcademicSelect key={`${key}-${parentId}`} kind={kind} label={academicLabels[key]} parentId={parentId}
      disabled={busy || (locked && !proposing)} value={items.get(academic[key] ?? -1)} onChange={(item) => {
        if (item) setItems((current) => new Map(current).set(item.id, item))
        setAcademic((previous) => {
          const next = { ...previous, [key]: item?.id ?? null }
          for (const child of childFields[key] ?? []) next[child] = null
          return next
        })
      }} />
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (proposing) {
        await api.post('/api/v1/auth/profile-change-requests', { academic, reason })
        setReason('')
        setProposing(false)
        setAcademic(initial.academic)
        setNotice('Đã gửi yêu cầu cho quản trị viên.')
      } else {
        await api.patch(PROFILE_URL, {
          name, bio, ...(student && { learning_goal: goal }), ...(instructor && { is_public: isPublic }),
          ...(operationalProfile && { specialization_ids: topics, ...(!locked && { academic }) }),
        })
        setNotice('Đã lưu hồ sơ cá nhân.')
      }
      await onSaved()
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }

  return <form className="min-w-0 space-y-4" onSubmit={save}>
    {!proposing && <section className={sectionClass}>
      <h2 className="font-semibold">Thông tin chung</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Họ và tên<input className={fieldClass} required minLength={2} maxLength={120} autoComplete="name"
          disabled={busy} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <div className="min-w-0 space-y-1">
          <label className="block space-y-1 text-sm font-medium">Email tài khoản<input className={fieldClass} type="email" value={initial.email ?? ''} readOnly /></label>
          <Link href="/account/settings#email" className="text-sm text-primary underline underline-offset-2">Đổi email</Link>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Tham gia ngày {new Date(initial.createdAt).toLocaleDateString('vi-VN')}</p>
      <label className="block space-y-1 text-sm font-medium">Giới thiệu
        <textarea className={fieldClass} value={bio} onChange={(event) => setBio(event.target.value)} rows={3} maxLength={1000} disabled={busy} />
        <span className="block text-right text-xs text-muted-foreground">{bio.length}/1000</span>
      </label>
      {student && <label className="block space-y-1 text-sm font-medium">Mục tiêu học tập
        <textarea className={fieldClass} value={goal} onChange={(event) => setGoal(event.target.value)} rows={2} maxLength={500} disabled={busy} />
      </label>}
      {instructor && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={isPublic} disabled={busy} onChange={(event) => setIsPublic(event.target.checked)} />
        Công khai giới thiệu, chuyên môn và thông tin đào tạo đã xác minh
      </label>}
    </section>}
    {operationalProfile && <section className={sectionClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{proposing ? 'Đề xuất thông tin đào tạo' : 'Thông tin đào tạo'}</h2>
        {!proposing && <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">
          {pending ? 'Đang chờ duyệt' : initial.verified_at ? 'Đã xác minh' : 'Chưa xác minh'}
        </span>}
      </div>
      {initial.institutional_code && <p className="text-sm"><span className="text-muted-foreground">{instructor ? 'Mã giảng viên' : 'Mã sinh viên'}</span> {initial.institutional_code}</p>}
      <div className="grid items-start gap-4 sm:grid-cols-2">{fields.map(catalogField)}</div>
      {!proposing && !initial.academic.organization_id && initial.profile.university &&
        <p className="text-xs text-muted-foreground">Đơn vị từ hồ sơ trước đây · {initial.profile.university}</p>}
      {!proposing && initial.latest_request?.note && <p className="text-sm text-muted-foreground">Phản hồi quản trị viên · {initial.latest_request.note}</p>}
      {!proposing && !pending && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => {
        setProposing(true); setNotice(''); setError('')
      }}>{initial.verified_at ? 'Yêu cầu cập nhật' : 'Yêu cầu xác minh'}</Button>}
      {proposing && <label className="block space-y-1 text-sm font-medium">Lý do gửi yêu cầu
        <textarea className={fieldClass} required minLength={5} maxLength={1000} value={reason}
          onChange={(event) => setReason(event.target.value)} disabled={busy} rows={3} />
      </label>}
    </section>}
    {operationalProfile && !proposing && <section className={sectionClass}>
      <h2 className="font-semibold">{topicLabel}</h2>
      <AcademicSelect kind="specialization" label={`Thêm ${topicLabel.toLowerCase()}`} excluded={topics}
        disabled={topics.length >= 20 || busy} onChange={(item) => {
          if (!item) return
          setItems((previous) => new Map(previous).set(item.id, item))
          setTopics((previous) => [...previous, item.id])
        }} />
      {topics.length > 0 && <ul className="flex flex-wrap gap-2">
        {topics.map((id) => <li key={id}><button type="button" disabled={busy}
          onClick={() => setTopics((previous) => previous.filter((value) => value !== id))}
          aria-label={`Bỏ ${items.get(id)?.name}`} className="rounded-md bg-muted px-2.5 py-1.5 text-sm hover:bg-secondary">
          {items.get(id)?.name} <span aria-hidden>×</span>
        </button></li>)}
      </ul>}
      {!topics.length && !initial.academic.major_id && initial.profile.field &&
        <p className="text-xs text-muted-foreground">Thông tin từ hồ sơ trước đây · {initial.profile.field}</p>}
    </section>}
    {error && <ErrorState message={error} />}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy}>{busy ? 'Đang lưu…' : proposing ? 'Gửi yêu cầu' : 'Lưu hồ sơ'}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={reset}>Hủy thay đổi</Button>
    </div>
  </form>
}
