## Using the control room

- **Operate** — the reactor regulating system (Automatic follows the *Power demand*; Manual lets you move each control device), the trip button, and the turbine.
- **Systems** — coolant pumps, electrical supplies, feedwater, the safety systems (switch one off to learn what it is for), and faults: a pipe break of any size and a station blackout.
- **Status** — every reading, the reactivity balance and the alarm tiles.
- **Time** (top left) runs the plant at up to an hour per second. It drops back to ×1 when an alarm comes in.

Reactivity is shown in **mk** for the PHWR (1 mk = 0.1 % Δk/k) and in **pcm** for the VVER (1 pcm = 0.001 % Δk/k), as each community does.

## What is modelled

**Neutrons.** Point kinetics with six groups of delayed neutrons and a small source:

```
dn/dt  = (ρ − β)/Λ · n + Σ λᵢ cᵢ + s
dcᵢ/dt = βᵢ/Λ · n − λᵢ cᵢ
```

Group yields and decay constants are Keepin's for thermal fission of uranium-235. β is 0.0055 for the PHWR equilibrium core and 0.0065 for the VVER; the prompt generation time Λ is 0.9 ms in heavy water and 25 µs in light water. The equations are solved implicitly, so the simulation stays exact in its long-time behaviour at any time step.

**Reactivity** is the sum of the control devices, the fuel temperature (Doppler) effect, the coolant temperature effect, the effect of steam bubbles (void) and xenon-135. Rod banks follow an S-shaped integral worth.

| | PHWR-700 | VVER-1000 |
|---|---|---|
| Fuel temperature coefficient | −0.006 mk/°C | −2.5 pcm/°C |
| Coolant temperature coefficient | +0.03 mk/°C | −45 pcm/°C + 4 pcm/°C per g/kg of boric acid |
| Full voiding of the coolant | +12 mk | strongly negative (the moderator is lost) |
| Equilibrium xenon at full power | −28 mk | −2700 pcm |
| Regulating device | 14 liquid zone controllers, 7 mk | working rod group, 900 pcm |
| Shutdown system 1 | 28 shutoff rods, −72 mk in 1.8 s | all 121 rods, −7300 pcm in 3 s |
| Shutdown system 2 | poison into the moderator, −300 mk | quick boron injection, −8000 pcm |

**Xenon and iodine.** Iodine-135 (yield 6.39 %, half-life 6.57 h) decays to xenon-135 (direct yield 0.24 %, half-life 9.14 h), which is also destroyed by absorbing neutrons. The peak after a trip from full power comes out at about −109 mk after ten hours in the PHWR and about −4450 pcm after eight hours in the VVER.

**Decay heat** follows the Untermyer–Weills formula for long operation, P/P₀ = 0.1[(t + 10)^−0.2 − 0.87(t + 2×10⁷)^−0.2], represented by eleven exponential groups (within 2 % from 0.1 s to a year), so that any power history gives the right heat.

**Heat transport.** One node for the fuel and two for the coolant in the core, then hot leg, steam generator and cold leg. The constants are derived from the design point of each plant, so that 100 % power is an exact steady state: for the VVER the model's steam flow is 1633 kg/s, the same as the design value of 4 × 1470 t/h. Pump coast-down is hyperbolic; natural circulation scales with the cube root of the power. Saturation properties are IAPWS-IF97.

**Pressure and inventory.** The pressuriser responds to the swelling of the coolant, with heaters, spray and relief valves. While liquid remains, the pressure cannot fall below the boiling pressure of the bulk coolant — which gives the pressure plateau of a small break. A break removes coolant at a rate that falls with pressure; accumulators inject without power below their set pressure and pumps need a supply. With no heat sink the coolant boils off through the relief valves.

**Steam side.** The steam generators are at saturation; the turbine valve, steam dump, relief valves, feedwater (main, auxiliary) and the passive heat removal system are modelled, with the level of water in the steam generators.

**Protection.** Trips on high neutron power, fast rise, high and low primary pressure, low flow, loss of two or more pumps, low steam generator level and (VVER) low margin to boiling. If shutdown system 1 has not brought the power down in 1.5 s, system 2 acts.

## Design data used

| | PHWR-700 | VVER-1000 (V-412) |
|---|---|---|
| Thermal / electrical power | 2166 MW / 700 MW | 3000 MW / 1000 MW |
| Coolant, moderator | heavy water, heavy water | light water |
| Core inlet / outlet | 266 °C / 310 °C | 291 °C / 321 °C |
| Primary pressure | about 9.9 MPa | 15.7 MPa |
| Fuel | natural UO₂, 392 channels of 12 bundles | enriched UO₂, 163 hexagonal assemblies |
| Steam pressure | about 4.4 MPa | 6.27 MPa |
| Steam generators | 4, vertical | 4, horizontal (PGV-1000M) |

## Limits — read these

- This is a teaching model with one fuel node and one average channel. It does not predict the behaviour of any real plant, and it must not be used for training, design or safety assessment.
- The reactivity coefficients and device worths are representative published values, rounded. Real cores change through the fuel cycle.
- Photoneutrons from heavy water, flux shape (and therefore xenon oscillations and regional overpower), samarium, fuel burn-up and refuelling are not modelled.
- The break model is a single volume. It reproduces the order of events of a loss-of-coolant accident, not its detailed timing. The power pulse of a large PHWR break is gentler here than in safety analyses.
- In the PHWR, an uncooled fuel channel passes its heat to the moderator (650 GJ of heat capacity and boil-off are allowed for). The calandria vault water beyond it is not modelled.
- Containment, hydrogen, fuel melting and relocation are outside the model: the simulation stops when the cladding exceeds 1200 °C.

## Sources

- G. R. Keepin, *Physics of Nuclear Kinetics*, Addison-Wesley, 1965 — delayed-neutron data.
- J. R. Lamarsh, A. J. Baratta, *Introduction to Nuclear Engineering*, 3rd ed. — kinetics, xenon, decay heat.
- S. Untermyer, J. T. Weills, *Heat Generation in Irradiated Uranium*, ANL-4790, 1952.
- N. E. Todreas, M. S. Kazimi, *Nuclear Systems I*, 2nd ed. — heat transport, natural circulation.
- T. W. Kerlin, B. R. Upadhyaya, *Dynamics and Control of Nuclear Reactors*, 2019 — lumped plant models.
- CANTEACH library, *Reactor Physics* and *CANDU Fundamentals* (https://canteach.candu.org) — PHWR reactivity devices and coefficients.
- Nuclear Power Corporation of India Ltd, published IPHWR-700 design data; IAEA Advanced Reactors Information System.
- OECD-NEA MDEP, *Technical Report TR-VVERWG-06: VVER-1000 design comparison* — Kudankulam V-412 data.
- W. Wagner et al., *The IAPWS Industrial Formulation 1997 for the Thermodynamic Properties of Water and Steam*.
