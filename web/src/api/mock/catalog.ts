import type { CatalogPlant } from '../../types'

export type CatalogEntry = Omit<CatalogPlant, 'stocked_plant_id'> & {
  category: string
  difficulty: 'easy' | 'medium' | 'hard'
  growth_rate: 'slow' | 'medium' | 'fast'
  /** The search term a Google Trends series would be stored under. */
  trend_term: string
}

type Row = [
  common: string,
  scientific: string,
  category: string,
  difficulty: CatalogEntry['difficulty'],
  growth: CatalogEntry['growth_rate'],
  needsCo2: boolean,
  propagation: string,
  restriction?: 'noxious' | 'states',
]

const TOPS = 'Cut the tops and replant them'
const RHIZOME = 'Divide the rhizome'
const RUNNERS = 'Separate the runners'
const CLUMP = 'Split the clump'
const DAUGHTERS = 'Lift off the daughter plants'
const BULB = 'Separate plantlets from the bulb'

const ROWS: Row[] = [
  ['Rotala rotundifolia', 'Rotala rotundifolia', 'stem', 'easy', 'fast', false, TOPS],
  ['Ludwigia repens', 'Ludwigia repens', 'stem', 'easy', 'fast', false, TOPS],
  ['Bacopa caroliniana', 'Bacopa caroliniana', 'stem', 'easy', 'medium', false, TOPS],
  ['Hornwort', 'Ceratophyllum demersum', 'stem', 'easy', 'fast', false, 'Cut side shoots'],
  ['Water wisteria', 'Hygrophila difformis', 'stem', 'easy', 'fast', false, TOPS],
  ['Pearl weed', 'Hemianthus micranthemoides', 'stem', 'medium', 'fast', false, TOPS],
  ['Java fern', 'Microsorum pteropus', 'rhizome', 'easy', 'slow', false, RHIZOME],
  ['Anubias nana petite', "Anubias barteri var. nana 'Petite'", 'rhizome', 'easy', 'slow', false, RHIZOME],
  ['Cryptocoryne wendtii', 'Cryptocoryne wendtii', 'rosette', 'easy', 'slow', false, RUNNERS],
  ['Dwarf sagittaria', 'Sagittaria subulata', 'rosette', 'easy', 'fast', false, RUNNERS],
  ['Italian val', 'Vallisneria spiralis', 'rosette', 'easy', 'fast', false, RUNNERS],
  ['Java moss', 'Taxiphyllum barbieri', 'moss', 'easy', 'medium', false, CLUMP],
  ['Christmas moss', 'Vesicularia montagnei', 'moss', 'medium', 'slow', false, CLUMP],
  ['Monte Carlo', 'Micranthemum tweediei', 'carpet', 'medium', 'medium', false, 'Cut the mat into squares'],
  ['Dwarf hairgrass', 'Eleocharis acicularis', 'carpet', 'medium', 'medium', false, RUNNERS],
  ['Amazon frogbit', 'Limnobium laevigatum', 'floating', 'easy', 'fast', false, DAUGHTERS],
  ['Red root floater', 'Phyllanthus fluitans', 'floating', 'medium', 'fast', false, DAUGHTERS],
  ['Dwarf water lily', 'Nymphaea stellata', 'bulb', 'easy', 'medium', false, BULB],
  ['Brazilian pennywort', 'Hydrocotyle leucocephala', 'stem', 'easy', 'fast', false, TOPS],
  ['Ludwigia Super Red', "Ludwigia palustris 'Super Red'", 'stem', 'easy', 'fast', false, TOPS],
  ['Pogostemon Octopus', "Pogostemon stellatus 'Octopus'", 'stem', 'easy', 'fast', false, TOPS],
  ['Guppy grass', 'Najas guadalupensis', 'stem', 'easy', 'fast', false, 'Break off any piece'],
  ['Water sprite', 'Ceratopteris thalictroides', 'stem', 'easy', 'fast', false, 'Pull off the plantlets'],
  ['Rotala macrandra', 'Rotala macrandra', 'stem', 'hard', 'fast', true, TOPS],
  ['Limnophila aromatica', 'Limnophila aromatica', 'stem', 'medium', 'medium', true, TOPS],
  ['Scarlet temple Mini', "Alternanthera reineckii 'Mini'", 'stem', 'medium', 'slow', true, TOPS],
  ['Bucephalandra Kedagang', "Bucephalandra 'Kedagang'", 'rhizome', 'easy', 'slow', false, RHIZOME],
  ['Anubias coffeefolia', "Anubias barteri 'Coffeefolia'", 'rhizome', 'easy', 'slow', false, RHIZOME],
  ['Amazon sword', "Echinodorus grisebachii 'Bleherae'", 'rosette', 'easy', 'medium', false, 'Pot up the plantlets'],
  ['Cryptocoryne parva', 'Cryptocoryne parva', 'rosette', 'medium', 'slow', false, RUNNERS],
  ['Staurogyne repens', 'Staurogyne repens', 'carpet', 'medium', 'medium', false, TOPS],
  [
    'Dwarf baby tears',
    "Hemianthus callitrichoides 'Cuba'",
    'carpet',
    'hard',
    'medium',
    true,
    'Cut the mat into squares',
  ],
  ['Weeping moss', 'Vesicularia ferriei', 'moss', 'easy', 'medium', false, CLUMP],
  ['Flame moss', "Taxiphyllum sp. 'Flame'", 'moss', 'easy', 'slow', false, CLUMP],
  ['Subwassertang', 'Lomariopsis lineata', 'moss', 'easy', 'slow', false, CLUMP],
  ['Tiger lotus', 'Nymphaea zenkeri', 'bulb', 'easy', 'medium', false, BULB],
  ['Banana plant', 'Nymphoides aquatica', 'bulb', 'easy', 'medium', false, 'Root a cut leaf'],
  ['Dwarf water lettuce', 'Pistia stratiotes', 'floating', 'easy', 'fast', false, DAUGHTERS, 'states'],
  ['Water spangles', 'Salvinia minima', 'floating', 'easy', 'fast', false, DAUGHTERS, 'states'],
  ['Giant salvinia', 'Salvinia molesta', 'floating', 'easy', 'fast', false, DAUGHTERS, 'noxious'],
  ['Hydrilla', 'Hydrilla verticillata', 'stem', 'easy', 'fast', false, TOPS, 'noxious'],
  ['Dwarf hygro', 'Hygrophila polysperma', 'stem', 'easy', 'fast', false, TOPS, 'noxious'],
  ['Ambulia', 'Limnophila sessiliflora', 'stem', 'easy', 'fast', false, TOPS, 'noxious'],
  ['Water spinach', 'Ipomoea aquatica', 'stem', 'easy', 'fast', false, TOPS, 'noxious'],
  ['Anchored water hyacinth', 'Eichhornia azurea', 'floating', 'easy', 'fast', false, DAUGHTERS, 'noxious'],
]

const RESTRICTION_NOTES = {
  noxious: 'On the federal noxious weed list, so it is illegal to ship between states.',
  states: 'Restricted in some states, so it cannot ship everywhere.',
}

export const CATALOG: CatalogEntry[] = ROWS.map(
  ([common_name, scientific_name, category, difficulty, growth_rate, needs_co2, propagation, restriction], index) => ({
    id: index + 1,
    common_name,
    scientific_name,
    category,
    difficulty,
    growth_rate,
    needs_co2,
    propagation,
    federal_noxious: restriction === 'noxious',
    restriction_note: restriction ? RESTRICTION_NOTES[restriction] : null,
    trend_term: common_name.toLowerCase(),
  }),
)
