'use client'

import { useState } from 'react'
import Image, { type ImageProps } from 'next/image'
import { BookOpen, Braces, ChartNoAxesCombined, Languages, Orbit, Palette, Sigma } from 'lucide-react'

const subjects = [
  { match: /python|java|sql|lập trình|web|code|api\b|git\b|phần mềm/i, icon: Braces },
  { match: /kế toán|kinh tế|marketing|dữ liệu|tài chính|kinh doanh/i, icon: ChartNoAxesCombined },
  { match: /tiếng |ngoại ngữ|ngôn ngữ|english|ielts|toeic/i, icon: Languages },
  { match: /khoa học|vật lý|hoá học|hóa học|sinh học/i, icon: Orbit },
  { match: /thiết kế|hội họa|nghệ thuật|đồ họa|ux\b/i, icon: Palette },
  { match: /toán|đại số|giải tích|thống kê/i, icon: Sigma },
]
const palettes = [
  'from-[#0a332c] via-[#197565] to-[#8ad5b2]',
  'from-[#123d56] via-[#187d8b] to-[#8be3cb]',
  'from-[#312964] via-[#a64e95] to-[#f4b2a2]',
  'from-[#182f69] via-[#416fd2] to-[#81dbfe]',
  'from-[#623358] via-[#d66779] to-[#ffd79f]',
]

function CoverArt({title}: {title: string}) {
  const Icon = subjects.find(subject => subject.match.test(title))?.icon ?? BookOpen
  const seed = Array.from(title).reduce((v, letter) => (v * 31 + letter.charCodeAt(0)) >>> 0, 0)
  return <span className={'absolute inset-0 isolate grid place-items-center overflow-hidden bg-gradient-to-br text-white '+palettes[seed % palettes.length]} aria-hidden>
    <svg viewBox="0 0 360 200" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" fill="none">
      {Array.from({length: 17}, (_, i) => <path key={i} stroke="white" strokeOpacity={.13 + i/120}
        d={`M-10 ${90 + i*8} Q100 ${250 - i*8} 200 ${132 + i*3} T400 ${36 - i*4}`}/>)}
      <circle cx="180" cy="100" r="78" stroke="white" strokeOpacity=".25" strokeDasharray="2 5"/>
      <circle cx="254" cy="75" r="4" fill="#fff" opacity=".72"/>
      <circle cx="110" cy="135" r="6" fill="#fff" opacity=".42"/>
    </svg>
    <span className="relative grid aspect-square h-[49%] rotate-[-7deg] place-items-center rounded-[27%] border border-white/40 bg-white/15 shadow-lg backdrop-blur-md">
      <Icon className="h-[58%] w-[58%]" strokeWidth={1.55}/>
    </span>
  </span>
}

export default function CourseCover({src, alt, ...props}: Omit<ImageProps,'src'> & {src?:string|null}) {
  const [failed, setFailed] = useState('')
  if (!src || failed === src || !/^(https?:\/\/|\/(?!\/))/.test(src)) {
    return <CoverArt title={alt}/>
  }
  return <Image {...props} alt={alt} src={src} unoptimized onError={() => setFailed(src)}/>
}
