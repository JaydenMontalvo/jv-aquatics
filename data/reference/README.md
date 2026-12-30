# Reference data

## `catalog_plants.csv`

A list of 70 aquarium plant species, loaded into the `catalog_plants` table. The "what to
grow next" insight suggests species from this list that the shop does not stock, and
refuses to suggest ones that are illegal or restricted to ship.

**Care columns** (`difficulty`, `growth_rate`, `needs_co2`, `propagation`) are general
hobby knowledge, simplified to a few levels. They are a starting point for a grower's own
judgement, not a care sheet. Conditions in one tank differ from another.

**`federal_noxious`** marks species on the US Federal Noxious Weed List, 7 CFR 360.200
(aquatic and wetland weeds). Moving these between states without a permit is illegal.
The eight rows marked here were checked against the published regulation:
https://www.govinfo.gov/content/pkg/CFR-2024-title7-vol5/xml/CFR-2024-title7-vol5-sec360-200.xml
and https://www.aphis.usda.gov/plant-pests-diseases/noxious-weeds. The federal list
contains more species than these; only ones that turn up in the aquarium trade are
included.

**`restriction_note`** marks species that are prohibited or regulated in some US states.
These notes come from general knowledge of the trade and were **not** checked against
each state's current list. They exist so the app errs on the side of not suggesting a
plant; they are not legal advice and the list is not complete. Before shipping any
plant to another state, check both states' rules, for example:

- Texas Parks and Wildlife, prohibited aquatic plants
- Florida Department of Agriculture, rule 5B-64.011
- California Department of Food and Agriculture, noxious weed list
- Washington State Noxious Weed Control Board

**`search_terms`** are the names used to match a species to search-interest data from a
Google Trends export, separated by `|`.

To add or correct a species, edit the CSV and run `jvaq init`. Rows are matched on
`scientific_name`.
