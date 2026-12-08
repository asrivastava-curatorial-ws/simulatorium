## What is calculated

**In the chamber** the propellants burn at constant pressure. The model finds the mixture of gases that has the same atoms and the same enthalpy as the liquids that went in, and the lowest possible Gibbs energy: chemical equilibrium. At 3,000 K and more, water and carbon dioxide are partly torn apart again into OH, H, O, CO and H₂, which is why flames are cooler than a simple energy balance suggests.

**In the nozzle** the gas expands without exchanging heat (constant entropy). Two limiting cases are offered:

- *Keeps reacting* (shifting equilibrium): the fragments recombine as the gas cools and hand back their energy. This is the upper limit.
- *Frozen*: the composition stays as it left the chamber. This is the lower limit.

A real engine lies between the two, usually nearer the upper limit.

**The throat** is found as the place where the mass flow per unit area, ρ·u, is greatest; there the gas moves at exactly the speed of sound. **The exit** is where the area has grown to the chosen multiple of the throat.

```
u = √(2·(h_chamber − h))                       speed anywhere in the nozzle
c* = p_c·A_t / ṁ                               characteristic velocity: the chamber's merit
F = ṁ·u_e + (p_e − p_a)·A_e                    thrust
I_sp = F / (ṁ·g₀)                              specific impulse, in seconds
```

The last term of the thrust is why an engine pushes harder in vacuum, and why a nozzle should bring the gas down to the pressure outside and no further.

This is the method of NASA's *Chemical Equilibrium with Applications* program for an infinite-area combustor. Against the reference values in Sutton and Biblarz (6.9 MPa expanded to 1 atmosphere) the model gives 299.7 s for oxygen–kerosene at a mixture ratio of 2.56 (book: 300 s) and 389.1 s for oxygen–hydrogen at 4.02 (book: 389.5 s).

## Real engines lose a little

An ideal engine does not exist. Incomplete mixing and burning cost 1 to 5 % of c*; friction, the spreading of the jet and incomplete recombination cost 1 to 4 % of the thrust coefficient; engines that drive their pumps with a gas generator throw that gas away. Under *Losses and pumps* you can set both efficiencies. For the real engines they are set so that the model matches the published specific impulse:

| Engine | Ideal I_sp in vacuum | Published | Ratio |
|---|---|---|---|
| Vikas | 312 s | 288 s | 92 % |
| CE-20 | 469 s | 442 s | 94 % |
| RS-25 | 463 s | 452.3 s | 98 % |
| F-1 | 335 s | 304 s | 91 % |
| RD-180 | 359 s | 338 s | 94 % |

The throat is sized to give the published vacuum thrust. The exit diameters that follow (2.25 m for the RS-25, 3.7 m for the F-1) are close to those of the real engines.

## The plume

- **Flow separation** is judged with Schmucker's criterion: the jet leaves the wall where the wall pressure has fallen to p_a·(1.88·M − 1)^−0.64.
- The **angle at which the jet's edge leaves the nozzle** follows from Prandtl–Meyer expansion to the outside pressure.
- The **spacing of the shock cells** ("Mach diamonds") follows Prandtl's formula, 1.3 × jet diameter × √(M² − 1).

The colours are an impression. A hydrogen flame is in truth almost invisible, a kerosene flame bright yellow from glowing soot.

## Pumps

Pump power is flow × pressure rise ÷ (density × efficiency), with a pump efficiency of 75 % and outlet pressures typical of each feed cycle. It is a rough figure: for the RS-25 it gives about 75 MW against 70 MW for the real high-pressure pumps.

## Limits

- One-dimensional flow; the chamber is taken to be much wider than the throat.
- Only gases: no soot (the mixture ratio is limited to where none forms), no condensation of water in very long nozzles, no solid propellants.
- Gas-generator flow, film cooling and heat lost to the walls are not modelled separately; they are inside the two efficiencies.
- No start-up, shut-down or combustion instability.
- Kerosene is the NASA model fuel CH₁.₉₅; UH 25 is 75 % UDMH with 25 % hydrazine hydrate.

## Sources

- S. Gordon, B. J. McBride, *Computer Program for Calculation of Complex Chemical Equilibrium Compositions and Applications*, NASA Reference Publication 1311, 1994 and 1996.
- B. J. McBride, S. Gordon, M. A. Reno, *Coefficients for Calculating Thermodynamic and Transport Properties of Individual Species*, NASA TM-4513, 1993.
- G. P. Sutton, O. Biblarz, *Rocket Propulsion Elements*, 9th ed., Wiley, 2017.
- D. K. Huzel, D. H. Huang, *Modern Engineering for Design of Liquid-Propellant Rocket Engines*, AIAA, 1992.
- R. H. Schmucker, *Flow Processes in Overexpanded Chemical Rocket Nozzles*, NASA TM-77396, 1984.
- *U.S. Standard Atmosphere, 1976*, NOAA, NASA and USAF.
- Engine data: ISRO and Liquid Propulsion Systems Centre (Vikas, CE-20); Aerojet Rocketdyne / L3Harris data sheet (RS-25); NASA Saturn V News Reference (F-1); NPO Energomash and Pratt & Whitney (RD-180).
