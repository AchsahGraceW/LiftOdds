# Phase 2 hand check: 20 random rule-parsed lifts (seed 2027)

Each row compares the parsed levels with the MTA short description, read by eye on 30 Dec 2026.

First pass: 19 of 20 matched. EL622 ("downtown A/B/C/D & 1 platforms") was read as both directions because of the plural "platforms". The rule now lets a direction word win, a test covers it, and the second pass below matched 20 of 20.

| Lift | Station | MTA short description | from | to | Match? |
|---|---|---|---|---|---|
| EL211 | 34 St-Herald Sq | Mezzanine to downtown N/Q/R/W | mezzanine | platform:downtown | yes |
| EL728X | Fulton St | Street to downtown 4/5 & mezzanines | street | platform:downtown | yes |
| EL405 | 21 St-Queensbridge | 21 St & 41 Av (NE corner) to mezzanine for service in both directions. | street | mezzanine | yes |
| EL144 | 125 St | Mezzanine to Uptown platform | mezzanine | platform:uptown | yes |
| EL404 | Roosevelt Island | Street (West Rd) to Jamaica-bound platform. | street | platform:jamaica-bound | yes |
| EL773 | Borough Hall | Joralemon St to 4/5 mezzanine. Transfer to 2/3 via Manhattan-bound 4/5 platform. | street | mezzanine | yes |
| EL159 | E 180 St | Street to Bronx-bound platform | street | platform:bronx-bound | yes |
| EL122 | Pelham Bay Park | Mezzanine to platform | mezzanine | platform | yes |
| EL610 | 6 Av | Mezzanine to platform. | mezzanine | platform | yes |
| EL179 | Dyckman St | street to uptown | street | platform:uptown | yes |
| EL609 | 6 Av | Mezzanine to platform. | mezzanine | platform | yes |
| EL742 | Chambers St | Mezzanine to Brooklyn-bound J/Z | mezzanine | platform:brooklyn-bound | yes |
| EL392 | Marcy Av | Street to Queens-bound platform | street | platform:queens-bound | yes |
| EL622 | 59 St-Columbus Circle | Mezzanine to downtown A/B/C/D & 1 platforms | mezzanine | platform:downtown | yes (after fix) |
| EL303 | Atlantic Av-Barclays Ctr | Mezzanine to Manhattan-bound D/N/R | mezzanine | platform:manhattan-bound | yes |
| EL737X | Atlantic Av-Barclays Ctr | Street to Manhattan-bound 2/3 & LIRR | street | platform:manhattan-bound | yes |
| EL233 | Times Sq-42 St | Mezzanine to uptown 1/2/3. | mezzanine | platform:uptown | yes |
| EL787 | New Dorp | Street to Tottenville-bound platform | street | platform:tottenville-bound | yes |
| EL518 | 181 St | Mezzanine to platform | mezzanine | platform | yes |
| EL429 | Queens Plaza | Mezzanine to Manhattan-bound platform. | mezzanine | platform:manhattan-bound | yes |

Note: EL773 also has a transfer leg ("via Manhattan-bound 4/5 platform"). The two ends are right, but the extra landing is not modelled. Phase 4 Level B must not route through it without checking.
