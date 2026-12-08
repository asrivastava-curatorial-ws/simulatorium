## What you are looking at

Each tower is a stack of trays. Liquid runs down, gas bubbles up through it, and on every tray deuterium moves between the two until they are in balance, with the liquid slightly the richer. The **separation factor** α says by how much:

```
α = [x / (1 − x)] / [y / (1 − y)]      x: deuterium fraction in the liquid,  y: in the gas
```

One tray achieves little; many trays in a row, with liquid and gas flowing against each other, multiply the effect. The coloured bars show the deuterium on each tray, on a logarithmic scale.

## Hydrogen sulphide – water (the Girdler sulphide process)

Water exchanges hydrogen with hydrogen sulphide gas without a catalyst:

```
H₂O + HDS ⇌ HDO + H₂S        α = 2.33 at 30 °C,  1.82 at 130 °C
```

Because α is larger when cold, the same gas *gives* deuterium to water in the cold tower and *takes it back* in the hot tower. The gas circulates in a closed loop and acts as a carrier that moves deuterium from the bottom of the hot tower to the bottom of the cold tower, where it accumulates. Part of the enriched water is drawn off there for the next stage.

The **working window**: the molar ratio of gas to water must lie between the two separation factors (1.82 to 2.33). Above it the cold tower cannot extract; below it the hot tower cannot strip. With 22 theoretical trays in each tower the model recovers about 20 % of the deuterium of the feed, enriched about fivefold — close to what first-stage towers achieve. To make one kilogram of heavy water, some thirty tonnes of water must pass through.

Limits set by chemistry: below about 29 °C at 2 MPa hydrogen sulphide and water form a solid hydrate, and a hotter hot tower needs steadily more steam to keep the gas saturated with water vapour.

## Ammonia – hydrogen

```
NH₃(liquid) + HD(gas) ⇌ NH₂D(liquid) + H₂(gas)      α ≈ 5.2 at −25 °C,  3.7 at 20 °C
```

Here the deuterium comes from hydrogen: the synthesis gas of an ammonia (fertiliser) plant, which holds 100–130 ppm. The gas rises through liquid ammonia in which potassium amide is dissolved as a catalyst, at 20 MPa or more so that enough hydrogen dissolves. The process is *monothermal* — one temperature — so the two ends need a chemical trick:

- at the **top**, the stripped gas goes on to ammonia synthesis, and part of that ammonia is the liquid sent down the tower;
- at the **bottom**, the enriched ammonia is **cracked** back into nitrogen and hydrogen, which re-enter the tower and climb the lower trays again.

The model shows why the plant's output is tied to its neighbour: about 1,500 t of ammonia a day supports roughly 100 t of heavy water a year.

## Final enrichment

Reactor-grade heavy water is 99.8 % D₂O. The last step is vacuum distillation of water, in which H₂O is only about 5 % more volatile than HDO at 50 °C (ln α = −0.160 + 69/T). The panel shows the least number of theoretical plates needed (the Fenske equation at total reflux).

## The model

- Every tray is a theoretical (equilibrium) stage with a liquid hold-up; the gas hold-up is neglected. For tray j, with liquid flow L and gas flow G: `H·dxⱼ/dt = L(xⱼ₋₁ − xⱼ) + G(yⱼ₊₁ − yⱼ)`, where yⱼ is in equilibrium with xⱼ.
- The equations for all trays are solved together with an implicit method, so that hours or days can pass in one step. Deuterium is conserved to machine precision.
- Separation factors: ln α = −0.150 + 301.9/T for H₂S–water (through the two values above) and ln α = −0.515 + 534.6/T for ammonia–hydrogen (through 3.7 at 20 °C and 8.3 at −70 °C), T in kelvin.

## Limits

- Real trays are far from equilibrium stages: a sieve tray in an H₂S tower achieves perhaps two-thirds of one, and an ammonia–hydrogen tray only a few per cent. The tray numbers here are *theoretical* trays.
- Humidification of the gas, the solubility of the gas in the liquid and the changes of flow they cause along the towers are not modelled; neither are the second and third stages of a hydrogen sulphide plant.
- The heat figures are simple estimates (warming the water and saturating the gas, before heat recovery; cracking enthalpy only), not plant energy consumption.
- Hydrogen sulphide is highly toxic and corrosive, and ammonia at 20 MPa with potassium amide is hazardous; the engineering that makes these plants safe is not part of this simulation.

## India's plants

The Heavy Water Board operates hydrogen sulphide–water plants at Rawatbhata near Kota and at Manuguru (185 t a year, commissioned in December 1991), and ammonia–hydrogen plants built beside fertiliser works at Baroda, Tuticorin (1978), Thal (1985) and Hazira (1991). A two-temperature ammonia–hydrogen plant was built at Talcher. India's first heavy water came from Nangal in 1962.

## Sources

- M. Benedict, T. H. Pigford, H. W. Levi, *Nuclear Chemical Engineering*, 2nd ed., McGraw-Hill, 1981, chapter 13.
- H. K. Rae (ed.), *Separation of Hydrogen Isotopes*, ACS Symposium Series 68, 1978.
- A. I. Miller, *Heavy Water: A Manufacturers' Guide for the Hydrogen Century*, Canadian Nuclear Society Bulletin 22 (1), 2001.
- G. M. Murphy (ed.), *Production of Heavy Water*, National Nuclear Energy Series III-4F, 1955.
- Heavy Water Board, Department of Atomic Energy, Government of India — plant descriptions.
