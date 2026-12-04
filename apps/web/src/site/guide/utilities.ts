import type { UtilityGuide } from './types'

// What each utility's own pages offer a family, read by hand on 2026-12-03 from the pages named in each url.
// Every quote is copied word for word from that page and must never be reworded: a family may act on it.
// Akron's site turned our reader away, so its guide holds no offers and is marked unread.
export const UTILITY_GUIDES: Readonly<Record<string, UtilityGuide>> = {
  detroit: {
    key: 'detroit',
    utility: 'Detroit Water and Sewerage Department (DWSD), City of Detroit',
    leadPage: 'https://detroitmi.gov/LSLR',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'yes',
      quote: 'DWSD will test for lead in the water at no charge at homes where there is a lead service line',
      url: 'https://detroitmi.gov/departments/water-and-sewerage-department/dwsd-projects/making-detroit-lead-safe/lead-and-water-testing',
    },
    filters: {
      offer: 'yes',
      quote: 'Any home where a collected sample has over 12 parts per billion of lead will be provided a water filter',
      url: 'https://detroitmi.gov/departments/detroit-water-and-sewerage-department/dwsd-projects/making-detroit-lead-safe/lead-service-line-replacement-program',
    },
    replacement: {
      offer: 'yes',
      quote: "With owner/occupant permission, the lead service line is replaced with copper at DWSD's expense",
      url: 'https://detroitmi.gov/departments/water-and-sewerage-department/dwsd-projects/making-detroit-lead-safe/lead-and-water-testing',
    },
    selfReport: {
      offer: 'yes',
      quote: 'Take a photo of your service line entering your house or building and complete this online self-verification form',
      url: 'https://app.smartsheet.com/b/form/a907177537ac44329b3dc8870b0613f8',
    },
    phone: '(313) 267-8000',
    unread: false,
  },
  denver: {
    key: 'denver',
    utility: 'Denver Water',
    leadPage: 'https://www.denverwater.org/your-water/water-quality/lead',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'yes',
      quote: 'Denver Water’s free water quality test for lead will help you identify if your residence',
      url: 'https://www.denverwater.org/your-water/water-quality/lead/request-lead-test',
    },
    filters: {
      offer: 'yes',
      quote: 'providing a free water pitcher, filter and replacement filters certified to remove lead to all customers who may have a lead service line',
      url: 'https://www.denverwater.org/your-water/water-quality/lead/filter-program',
    },
    replacement: {
      offer: 'yes',
      quote: 'will replace customer-owned lead service lines with copper lines at no direct charge to the customer',
      url: 'https://www.denverwater.org/your-water/water-quality/lead/lead-service-lines',
    },
    selfReport: {
      offer: 'yes',
      quote: 'walk through how to locate your service line and determine the material through a scratch test',
      url: 'https://survey123.arcgis.com/share/c993aa3016094f72b7a51d0d1fd240d4',
    },
    phone: '303-893-2444',
    unread: false,
  },
  philadelphia: {
    key: 'philadelphia',
    utility: 'Philadelphia Water Department (PWD)',
    leadPage: 'https://water.phila.gov/lead/',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'yes',
      quote: 'The Philadelphia Water Department (PWD) offers free lead and copper tests to interested customers.',
      url: 'https://water.phila.gov/lead/request-testing/',
    },
    filters: {
      offer: 'no',
      quote: 'After the service line is replaced, we’ll provide pitcher filters with instructions for temporary use.',
      url: 'https://water.phila.gov/service-line/verification/',
    },
    replacement: {
      offer: 'yes',
      quote: 'provide free water service line replacements to selected areas of North Philadelphia and West Philadelphia',
      url: 'https://water.phila.gov/lead/service-line-replacement-pilot-program/',
    },
    selfReport: {
      offer: 'yes',
      quote: 'Please include a photo of your service line at the meter, or a plumber’s report detailing the service line has been replaced.',
      url: 'https://water.phila.gov/service-line/',
    },
    phone: '(215) 683-8825',
    unread: false,
  },
  dallas: {
    key: 'dallas',
    utility: 'Dallas Water Utilities (DWU), City of Dallas',
    leadPage: 'https://dallascityhall.com/departments/waterutilities/Pages/Lead-and-Copper-.aspx',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'yes',
      quote: "DWU's Water Quality Division offers customers free lead testing of their water upon request by calling 3-1-1.",
      url: 'https://dallascityhall.com/departments/waterutilities/Pages/Lead-and-Copper-.aspx',
    },
    filters: {
      offer: 'not-found',
      quote: null,
      url: null,
    },
    replacement: {
      offer: 'no',
      quote: 'To date, DWU has not identified any lead service lines through its service line inventory efforts.',
      url: 'https://www.dallascitynews.net/dwu093026',
    },
    selfReport: {
      offer: 'yes',
      quote: 'The survey will ask customers to locate and identify the material of their water service line',
      url: 'https://bit.ly/CustomerServiceLineSurvey',
    },
    phone: '214-670-0915',
    unread: false,
  },
  stlouis: {
    key: 'stlouis',
    utility: 'City of St. Louis Water Division',
    leadPage: 'https://www.stlouis-mo.gov/government/departments/public-utilities/water/lead-service-line.cfm',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'ask',
      quote: 'To volunteer for our lead sampling and testing program, please email lcrsamples@stlwater.com',
      url: 'https://www.stlwater.com/water-quality/lead-and-water.php',
    },
    filters: {
      offer: 'not-found',
      quote: null,
      url: null,
    },
    replacement: {
      offer: 'no',
      quote: 'Currently, property owners are responsible for replacing service lines, because service lines are owned by the property owner.',
      url: 'https://www.stlouis-mo.gov/government/departments/public-utilities/water/lead-service-line.cfm',
    },
    selfReport: {
      offer: 'yes',
      quote: 'Take 1-3 photos of your water service line to include in your report.',
      url: 'https://portal.laserfiche.com/p0714/forms/LSL-Form',
    },
    phone: '(314) 771-2255',
    unread: false,
  },
  dc: {
    key: 'dc',
    utility: 'DC Water (District of Columbia Water and Sewer Authority), with the DC Department of Energy and Environment',
    leadPage: 'https://www.dcwater.com/lead',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'yes',
      quote: 'DC Water offers annual free lead testing for residential and commercial customers.',
      url: 'https://www.dcwater.com/resources/lead/partners-removing-lead/home-owner-tools-0/customer-can-get-free-lead-test',
    },
    filters: {
      offer: 'no',
      quote: 'After performing a lead service line replacement, DC Water protects public health by providing a Brita water pitcher with a filter that lasts for 6 months',
      url: 'https://www.dcwater.com/leadfaqs',
    },
    replacement: {
      offer: 'yes',
      quote: 'ALL homeowners enrolled in the program will receive a 100% discount on their private service line replacement.',
      url: 'https://www.dcwater.com/resources/lead/partners-removing-lead/replacelead/customer-initiated-private-side-lead-replacement',
    },
    selfReport: {
      offer: 'yes',
      quote: 'please send a photograph and your identification of the material to leadtest@dcwater.com',
      url: 'https://www.dcwater.com/leadfaqs',
    },
    phone: '202-787-4044',
    unread: false,
  },
  akron: {
    key: 'akron',
    utility: 'City of Akron Water Supply Bureau (Service Department)',
    leadPage: 'https://www.akronohio.gov/departments/service/water_supply_bureau/lead_mitigation.php',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'not-found',
      quote: null,
      url: null,
    },
    filters: {
      offer: 'not-found',
      quote: null,
      url: null,
    },
    replacement: {
      offer: 'not-found',
      quote: null,
      url: null,
    },
    selfReport: {
      offer: 'not-found',
      quote: null,
      url: null,
    },
    phone: null,
    unread: true,
  },
  nys: {
    key: 'nys',
    utility: "New York State Department of Health (statewide; the residents' water supplier is a separate local utility)",
    leadPage: 'https://health.ny.gov/environmental/water/drinking/service_line/',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'no',
      quote: 'Certified commercial laboratories can test for lead in drinking water. The cost ranges from $15 to $50 per sample.',
      url: 'https://health.ny.gov/environmental/water/drinking/lead/',
    },
    filters: {
      offer: 'not-found',
      quote: null,
      url: null,
    },
    replacement: {
      offer: 'ask',
      quote: 'LSLRP-awarded municipalities will work with homeowners to confirm the presence of a lead service line and the need to have it replaced.',
      url: 'https://health.ny.gov/environmental/water/drinking/lslrp/index.htm',
    },
    selfReport: {
      offer: 'not-found',
      quote: null,
      url: null,
    },
    phone: '518-402-7600',
    unread: false,
  },
  pittsburgh: {
    key: 'pittsburgh',
    utility: "Pittsburgh Water and Sewer Authority (PWSA, now 'Pittsburgh Water')",
    leadPage: 'https://www.pgh2o.com/your-water/community-lead-response',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'yes',
      quote: 'to request a free lead test kit. This service is available to residential homes that receive drinking water from Pittsburgh Water.',
      url: 'https://www.pgh2o.com/your-water/community-lead-response/facts-about-lead-drinking-water',
    },
    filters: {
      offer: 'yes',
      quote: 'If your test comes back with elevated lead levels, a free water filter pitcher certified to remove lead will be provided.',
      url: 'https://www.pgh2o.com/leadform',
    },
    replacement: {
      offer: 'yes',
      quote: 'When a private service line is made of lead, we will work with the property owner to replace the line at no direct cost.',
      url: 'https://www.pgh2o.com/construction-maintenance/lead-line-replacement-programs',
    },
    selfReport: {
      offer: 'yes',
      quote: 'Pittsburgh Water is asking some water service customers to identify their private service line material',
      url: 'https://www.pgh2o.com/your-water/community-lead-response/identify-private-service-line-material',
    },
    phone: '412-255-8987',
    unread: false,
  },
  norfolk: {
    key: 'norfolk',
    utility: 'City of Norfolk Department of Utilities',
    leadPage: 'https://norfolk.gov/5834/Lead-Reduction-Resources',
    checkedOn: '2026-12-03',
    testKit: {
      offer: 'ask',
      quote: 'contact the Water Quality Lab for a sampling kit by calling 757-441-5678',
      url: 'https://www.norfolk.gov/5839/Customer-Self-Reporting',
    },
    filters: {
      offer: 'not-found',
      quote: null,
      url: null,
    },
    replacement: {
      offer: 'yes',
      quote: 'All work is organized by Norfolk Utilities and provided at no cost to residents',
      url: 'https://norfolk.gov/6310/Replacement-Program',
    },
    selfReport: {
      offer: 'yes',
      quote: 'Take one or more well-lit photos capturing the results of the tests.',
      url: 'https://www.norfolk.gov/5839/Customer-Self-Reporting',
    },
    phone: '757-664-6700',
    unread: false,
  },
}
