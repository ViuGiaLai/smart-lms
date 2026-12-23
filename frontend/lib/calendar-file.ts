type Event = {id:string; at:string; endsAt?:string; title:string; course:string; href:string}

function escapeText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/[,;]/g, '\\$&')
}

// iCalendar physical lines are limited to 75 bytes. Never split a UTF-8 character.
function fold(line: string) {
  const encoder = new TextEncoder()
  let result = '', used = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    if (used + size > 75) {
      result += '\r\n '
      used = 1
    }
    result += char
    used += size
  }
  return result
}

const stamp = (value: Date) => value.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/, 'Z')

export function calendarFile(events: Event[], origin: string, now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SmartTutor LMS//Calendar//VI', 'CALSCALE:GREGORIAN']
  for (const event of events) {
    const link = new URL(event.href, origin)
    lines.push('BEGIN:VEVENT', 'UID:' + event.id + '@' + link.hostname, 'DTSTAMP:' + stamp(now),
      event.at.length === 10 ? 'DTSTART;VALUE=DATE:' + event.at.replaceAll('-', '') : 'DTSTART:' + stamp(new Date(event.at)))
    if (event.endsAt) lines.push('DTEND:' + stamp(new Date(event.endsAt)))
    lines.push('SUMMARY:' + escapeText(event.title), 'DESCRIPTION:' + escapeText(event.course),
      'URL:' + link.href, 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
