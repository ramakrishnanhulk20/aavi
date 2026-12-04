// What a utility's own pages offer a family, as checked by hand on a stated day. Every quote is copied
// word for word from the page at `url`.
export type Offer = 'yes' | 'ask' | 'no' | 'not-found'

export interface UtilityOffer {
  offer: Offer
  quote: string | null
  url: string | null
}

export interface UtilityGuide {
  // The source key, as /api/cities and the lookup reply give it.
  key: string
  utility: string
  leadPage: string
  // YYYY-MM-DD
  checkedOn: string
  testKit: UtilityOffer
  filters: UtilityOffer
  replacement: UtilityOffer
  selfReport: UtilityOffer
  // As printed on the utility's page, or null.
  phone: string | null
  // True when the utility's site refused our reader, so nothing above could be checked.
  unread: boolean
}

export interface EpaStep {
  id: string
  text: string
  quote: string
  source: string
  url: string
}
