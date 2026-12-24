// TypeScript types and interfaces for SmartTutor LMS

// ===== User & Auth =====
export interface User {
  id: string
  email: string
  fullName: string
  avatar?: string
  role: 'student' | 'instructor' | 'admin'
  createdAt: string
  updatedAt: string
}

export interface AuthTokens {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

export interface LoginCredentials {
  email: string
  password: string
}

export interface RegisterData {
  email: string
  password: string
  fullName: string
  role?: 'student' | 'instructor'
}

// ===== Course & Multi-Domain Master Specification =====
export interface Category {
  id: string
  name: string
  slug: string
  icon?: string
}

export interface LearningCategoryItem {
  id: number
  name: string
  slug: string
  description?: string | null
  icon?: string | null
  parentId?: number | null
  orderIndex: number
  isActive: boolean
  children?: LearningCategoryItem[]
}

export interface EducationLevelItem {
  id: number
  name: string
  code: string
  description?: string | null
  orderIndex: number
  isActive: boolean
}

export type TutorMode = 'socratic' | 'direct' | 'practice'

export interface DiscoveryJobItem {
  id: number
  topic: string
  targetLevel?: string | null
  domainCategory?: string | null
  status: 'pending' | 'approved' | 'rejected' | 'converted'
  summary?: string | null
  itemCount?: number
  blueprint?: Record<string, any> | null
  createdAt: string
}

export interface TopicMasteryItem {
  lessonId?: number | null
  lastAssessedAt?: string
  topicName: string
  masteryScore: number
  attemptsCount: number
  strongPoints: string[]
  weakPoints: string[]
  recommendedNextStep?: string | null
}

export interface CourseMasteryItem {
  courseId: number
  courseTitle: string
  category: string
  gradeLabel?: string | null
  overallMastery: number
  topics: TopicMasteryItem[]
  strongAreas: string[]
  needsReviewAreas: string[]
}

export interface StudentTopicMasteryOverview {
  overallMastery: number | null
  courses: CourseMasteryItem[]
}

export interface Instructor {
  id: string
  fullName: string
  avatar?: string
  bio?: string
  rating: number
  totalStudents: number
  totalCourses: number
}

export interface Lesson {
  id: string
  title: string
  description?: string
  videoUrl?: string
  videoDuration: number // in seconds
  order: number
  isFree: boolean
  isCompleted?: boolean
  resources?: LessonResource[]
}

export interface LessonResource {
  id: string
  title: string
  type: 'pdf' | 'link' | 'file'
  url: string
}

export interface Section {
  id: string
  title: string
  order: number
  lessons: Lesson[]
}

export interface Course {
  id: string
  title: string
  slug: string
  description: string
  shortDescription: string
  thumbnail: string
  previewVideo?: string
  price: number
  discountPrice?: number
  currency: string
  level: 'beginner' | 'intermediate' | 'advanced'
  categoryId?: number | null
  categoryName?: string | null
  educationLevelId?: number | null
  educationLevelName?: string | null
  gradeLabel?: string | null
  proficiencyLevel?: string | null
  targetAudience?: string | null
  language: string
  duration: number // total seconds
  totalLessons: number
  totalStudents: number
  rating: number
  totalReviews: number
  instructor: Instructor
  category: Category
  tags: string[]
  sections: Section[]
  whatYouLearn: string[]
  requirements: string[]
  isPublished: boolean
  isEnrolled?: boolean
  progress?: number // 0-100
  createdAt: string
  updatedAt: string
}

export interface CourseListItem {
  id: string
  title: string
  slug: string
  description?: string
  shortDescription?: string
  thumbnail: string
  price: number
  discountPrice?: number
  currency?: string
  level: 'beginner' | 'intermediate' | 'advanced'
  categoryId?: number | null
  categoryName?: string | null
  educationLevelId?: number | null
  educationLevelName?: string | null
  gradeLabel?: string | null
  proficiencyLevel?: string | null
  targetAudience?: string | null
  duration: number
  totalLessons: number
  totalStudents?: number
  rating?: number
  totalReviews?: number
  instructor: Pick<Instructor, 'id' | 'fullName' | 'avatar'>
  category: Category
  isEnrolled?: boolean
  progress?: number
}

// ===== Enrollment =====
export type CourseActivity = {
  id: number
  title: string
  kind: 'lesson' | 'assignment' | 'quiz' | 'class'
  state: 'missing' | 'pending' | 'graded' | 'passed' | 'failed' | 'unattempted' | 'unfinished' | 'published' | 'unpublished'
  availability?: 'resume' | 'study' | 'open' | 'late' | 'upcoming' | 'pending' | 'finalizing' | 'closed' | 'exhausted' | 'unavailable' | 'unpublished' | 'published' | 'done'
  actionAt?: string | null
  attempts?: number
  maxAttempts?: number | null
  score?: number | null
  maximum?: number
  threshold?: number
}

export interface Enrollment {
  id: string
  userId: string
  courseId: string
  course: CourseListItem
  enrolledAt?: string
  completedAt?: string
  progress: number
  completedLessons?: number
  totalLessons?: number
  lastAccessedAt?: string | null
  resumeLesson?: {
    id: string; title: string; section?: string | null; number: number; duration: number
    required: boolean; position: number; completed: boolean; accessedAt?: string | null
  } | null
  outcome?: {nextActivity?: CourseActivity | null; isComplete: boolean; isEligible: boolean; reasons: string[]; grade?: number | null; certificateEnabled: boolean}
  learningStatus?: 'not_started' | 'in_progress' | 'completed'
  certificateUrl?: string
}

// ===== Course Reviews =====
export interface CourseReviewItem {
  id: number
  rating: number
  comment: string
  createdAt?: string | null
  updatedAt?: string | null
  user: {
    id: string
    fullName: string
    avatarUrl?: string | null
  }
  isMine?: boolean
}

export interface CourseReviewSummary {
  averageRating: number
  totalReviews: number
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>
}

export interface CourseReviewsPayload {
  summary: CourseReviewSummary
  items: CourseReviewItem[]
  myReview: CourseReviewItem | null
  page: number
  limit: number
  total: number
  totalPages: number
}

// ===== Progress =====
export interface LessonProgress {
  lessonId: string
  isCompleted: boolean
  watchedSeconds: number
  completedAt?: string
}

export interface CourseProgress {
  courseId: string
  completedLessons: string[]
  totalLessons: number
  percentage: number
  lastLessonId?: string
}

// ===== AI Chat =====
export type MessageRole = 'user' | 'assistant' | 'system'

export interface ChatSourceRef {
  content?: string
  similarity?: number | null
  document_id?: string | null
  page?: number | string | null
  filename?: string | null
  chunk_index?: number
  lesson_id?: number | string | null
  course_id?: number | string | null
  youtube_video_id?: string | null
  /** Tên video/bài giảng để hiển thị nguồn trích dẫn dễ hiểu. */
  video_title?: string | null
  /** Tên bài học chứa đoạn trích (Backend lấy từ DB, không do client gửi). */
  lesson_title?: string | null
  source_type?: string | null
  start_seconds?: number | null
  end_seconds?: number | null
  start_timestamp?: string | null
  end_timestamp?: string | null
}

export interface ChatMessage {
  frame?: { messageId: number; second: number; expiresAt: string }
  id: string
  /** ID thật trong PostgreSQL (dạng `db-123`) sau khi backend lưu câu trả lời. */
  serverId?: string
  role: MessageRole
  content: string
  timestamp: string
  isStreaming?: boolean
  /** Đánh giá đã lưu của người học cho câu trả lời này. */
  feedback?: 'up' | 'down' | null
  metadata?: {
    lessonId?: string
    courseId?: string
    sources?: Array<string | ChatSourceRef>
  }
}

export interface ChatSession {
  id: string
  courseId: string
  lessonId?: string
  messages: ChatMessage[]
  createdAt: string
  updatedAt: string
}

export interface SendMessagePayload {
  message: string
  courseId: string
  lessonId?: string
  sessionId?: string
  context?: string
}

// ===== Review =====
export interface Review {
  id: string
  userId: string
  user: Pick<User, 'id' | 'fullName' | 'avatar'>
  courseId: string
  rating: number
  comment: string
  createdAt: string
}

// ===== API Response Wrappers =====
export interface ApiResponse<T> {
  data: T
  message: string
  success: boolean
}

export interface PaginatedResponse<T> {
  data: T[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface ApiError {
  message: string
  statusCode: number
  errors?: Record<string, string[]>
}

// ===== Course Creation =====
export interface CreateCourseData {
  title: string
  shortDescription: string
  description: string
  categoryId: string
  level: 'beginner' | 'intermediate' | 'advanced'
  language: string
  price: number
  discountPrice?: number
  currency: string
  tags: string[]
  whatYouLearn: string[]
  requirements: string[]
}

export interface CreateLessonData {
  title: string
  description?: string
  order: number
  isFree: boolean
  videoFile?: File
}

export interface CreateSectionData {
  title: string
  order: number
}

// ===== Dashboard =====
export interface StudentDashboardStats {
  weekActivity?: boolean[]
  todayIndex?: number
  totalEnrolled: number
  totalCompleted: number
  totalInProgress: number
  studySeconds: number
  totalWatchTime: number // seconds
  currentStreak: number
  longestStreak: number
}

export interface InstructorDashboardStats {
  totalCourses: number
  totalStudents: number
  totalRevenue: number
  averageRating: number
  totalReviews: number
  monthlyRevenue: MonthlyRevenue[]
}

export interface MonthlyRevenue {
  month: string
  revenue: number
  students: number
}

// ===== Notification =====
export interface Notification {
  id: string
  type: 'enrollment' | 'review' | 'completion' | 'announcement'
  title: string
  message: string
  isRead: boolean
  createdAt: string
  link?: string
}

// ===== Utility Types =====
export type SortOrder = 'asc' | 'desc'

export interface CourseFilters {
  instructor_id?: number
  search?: string
  category?: string
  categoryId?: number | string
  category_id?: number | string
  educationLevelId?: number | string
  education_level_id?: number | string
  targetAudience?: string
  target_audience?: string
  level?: Course['level']
  minPrice?: number
  maxPrice?: number
  minRating?: number
  language?: string
  sortBy?: 'popularity' | 'rating' | 'newest' | 'price'
  sortOrder?: SortOrder
  page?: number
  limit?: number
}
