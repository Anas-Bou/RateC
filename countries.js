const regions = {
  Europe:
    'AL AD AT BY BE BA BG HR CZ DK EE FI FR DE GR VA HU IS IE IT LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB',
  Asia: 'AF AM AZ BH BD BT BN KH CN CY GE IN ID IR IQ IL JP JO KZ KW KG LA LB MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TJ TH TL TR TM AE UZ VN YE',
  Africa:
    'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW',
  'North America': 'AG BS BB BZ CA CR CU DM DO SV GD GT HT HN JM MX NI PA KN LC VC TT US',
  'South America': 'AR BO BR CL CO EC GY PY PE SR UY VE',
  Oceania: 'AU FJ KI MH FM NR NZ PW PG WS SB TO TV VU',
};
const names = new Intl.DisplayNames('en', { type: 'region' });
const shortNames = {
  CD: 'DR Congo',
  CG: 'Republic of the Congo',
  PS: 'Palestine',
  VA: 'Vatican City',
  CZ: 'Czechia',
  TR: 'Türkiye',
  MM: 'Myanmar',
  TL: 'Timor-Leste',
  CI: 'Côte d’Ivoire',
};
export const countries = Object.entries(regions).flatMap(([region, list]) =>
  list.split(' ').map((code) => ({ code, region, name: shortNames[code] || names.of(code) })),
);
export const byCode = new Map(countries.map((country) => [country.code, country]));
