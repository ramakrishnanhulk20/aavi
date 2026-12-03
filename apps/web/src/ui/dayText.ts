const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "2024-10-16" to "Oct 16, 2024". Read from the text itself, so no time zone can move the day.
export function formatDay(isoDay: string): string {
  const [year, month, day] = isoDay.split('-')
  return `${MONTHS[Number(month) - 1]} ${Number(day)}, ${year}`
}
