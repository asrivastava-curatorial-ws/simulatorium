## The idea

Water at height has potential energy. A mass flow ρQ falling through a head H gives up power ρ·g·Q·H, and a turbine and generator turn about nine-tenths of it into electricity:

```
P = η · ρ · g · Q · H          ρ = 1000 kg/m³,  g = 9.81 m/s²,  Q in m³/s,  H in m
```

So 100 m³/s falling 100 m is worth about 90 MW. The same power can come from little water falling far or from much water falling a short way, and that choice decides the machine.

## Three turbines

| | Head | How it works | Part-load behaviour |
|---|---|---|---|
| **Pelton** | above about 250 m | Free jets strike buckets on the rim of a wheel turning in air. | Very flat: needles throttle each jet. |
| **Francis** | about 30 to 500 m | Water spirals inward through guide vanes and a runner with fixed blades, fully submerged. | A sharp peak near 90 % flow; rough running at 30 to 55 %. |
| **Kaplan** | below about 50 m | A propeller whose blades turn together with the guide vanes. | Flat down to about a third of the flow. |

Which one fits is set by the **specific speed**, ω·√(P/ρ) / (g·H)^(5/4), shown under Read-outs: roughly 0.05–0.4 for Pelton wheels, 0.4–2.2 for Francis and 1.8–5 for Kaplan turbines.

## What is modelled

- **Reservoir.** Storage rises with level as a power law. Level changes by inflow minus the turbines, the spillway and the bottom outlet. Near the lowest working level the turbines are held to the river's flow.
- **Spillway.** A gated ogee crest: free weir flow Q = 2.1·L·H^1.5 when the gates are clear of the water, orifice flow under a partly open gate. In automatic mode the gates pass whatever the turbines cannot take once the reservoir is full.
- **Tailwater** rises with the flow in the river, so a low-head plant loses head, and power, exactly when water is most plentiful.
- **Penstock.** Friction head falls as Q². In real time the water in the penstock is a rigid column with inertia: (L/gA)·dQ/dt = gross head − friction − head across the turbine. Closing the gates must stop that column, and the pressure rises: **water hammer**. The *water starting time* T_w = L·V/(g·H) measures how sluggish the column is.
- **Turbine.** Flow follows the gate and the square root of the head. Hydraulic efficiency depends on flow as in typical measured hill charts; friction and windage are subtracted. Away from synchronous speed the shaft power falls to zero at the runaway speed (about 1.75 to 2.4 times normal).
- **Island grid.** One unit and its load: 2H·n·dn/dt = shaft power − load, with an inertia constant H of 3.5 s. A proportional–integral governor moves the gates, no faster than the servomotors allow. Because opening the gates first *lowers* the head at the turbine, the power at first moves the wrong way; this is why hydro governors must be slow, and why a high gain makes the frequency hunt.
- **Pelton deflectors** turn the jet away from the buckets at once when load is lost, so that the needles can close slowly.
- **A monsoon year** follows a typical Indian river: low flow until mid-June, a peak in August, and a long recession. **A flood wave** rises to its peak in the time given for each plant and recedes more slowly.

## The three plants

They are typical of their kind, not copies of particular stations.

| | Storage dam | Mountain plant | River barrage |
|---|---|---|---|
| Turbines | 4 × 150 MW Francis | 4 × 80 MW Pelton | 5 × 40 MW Kaplan |
| Rated head | 140 m | 480 m | 22 m |
| Speed | 187.5 rpm | 500 rpm | 93.75 rpm |
| Live storage | about 4,100 million m³ | about 1,000 million m³ | about 19 million m³ |
| Penstock | 250 m | 1,500 m | 40 m |

## Limits

- Efficiency curves are typical shapes. A real turbine has a measured hill chart in which efficiency depends on head as well as flow.
- The penstock is treated as rigid and the water as incompressible. That is sound for the gate movements allowed here; a closure faster than the pressure wave's return time (2L/a, about a second for a kilometre) is governed instead by the Joukowsky limit Δh = a·ΔV/g, and by the elasticity the model leaves out. Surge tanks are not modelled.
- Turbine flow is taken as independent of speed, and cavitation is not modelled.
- Reservoir evaporation, seepage, sediment and the travel time of floods along the river are left out.
- The grid is either infinitely strong or a single load. Real grids lie in between, and share load between machines by speed droop.

## Sources

- R. L. Daugherty, J. B. Franzini, E. J. Finnemore, *Fluid Mechanics with Engineering Applications*, McGraw-Hill: turbines, specific speed, similarity laws.
- M. H. Chaudhry, *Applied Hydraulic Transients*, 3rd ed., Springer, 2014: water hammer and governing stability.
- P. Kundur, *Power System Stability and Control*, McGraw-Hill, 1994, chapter 9: hydraulic turbine and governor models, water starting time.
- United States Bureau of Reclamation, *Design of Small Dams*, 3rd ed., 1987: spillway discharge coefficients.
- IEC 60193, *Hydraulic turbines, storage pumps and pump-turbines: Model acceptance tests*: definitions of efficiency and hill charts.
- IEEE Std 1207, *Guide for the Application of Turbine Governing Systems for Hydroelectric Generating Units*.
