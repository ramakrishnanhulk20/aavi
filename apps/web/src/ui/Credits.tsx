import type { CitiesBody } from '../client/types'
import { CREDITS_LABEL, type Load } from './countModel'
import { Motif } from './Motif'

export function Credits({ cities }: { cities: Load<CitiesBody> }) {
  if (cities.status !== 'ok' || cities.value.cities.length === 0) return null
  return (
    <div className="credits">
      <p className="t-credits m-0">{CREDITS_LABEL}</p>
      <ul className="credits-list t-credits m-0 p-0 list-none" role="list">
        {cities.value.cities.map((c, index) => (
          <li key={c.key}>
            {index > 0 && <Motif width={8} height={5} />}
            <span>{c.name}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
