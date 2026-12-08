## What is calculated

One cylinder is followed through its 720° cycle in steps of half a degree. At every step the model works out:

- **Flow through the valves.** Compressible flow through the gap under each poppet valve, in whichever direction the pressures push it. Gas pushed back into the intake port is drawn in again first. The intake manifold pressure is the one at which the throttle passes exactly what the cylinders draw.
- **Energy.** Internal energy changes by the work of the piston, the heat lost to the walls and the enthalpy of gas flowing in and out. The properties of air, fuel vapour and burnt gas come from NASA polynomials. Above 1700 K the burnt gas is kept in chemical equilibrium, so the energy absorbed when CO₂ and H₂O break apart is counted.
- **Burning (spark ignition).** The fraction burnt follows a Wiebe curve from the spark. Its length grows with engine speed and with leftover exhaust gas, and shrinks as the laminar flame speed of the mixture rises (Metghalchi and Keck). Outside the flammable range the mixture misfires. Three per cent of the charge is taken to escape burning in crevices and at the walls.
- **Burning (diesel).** The fuel ignites after a delay (Hardenberg and Hase) and then burns in a fast premixed part and a slower mixing-controlled part (Watson).
- **Heat loss** to head, piston and liner: Woschni's correlation.
- **Knock.** The unburnt gas is compressed by the piston and by the flame. The Livengood–Wu integral of its auto-ignition delay (Douaud and Eyzat, with the fuel's octane number) says when it would explode by itself. If that happens before the flame has consumed it, the engine knocks.
- **Friction** as a mean effective pressure, rising with peak pressure and piston speed (after Chen and Flynn).

The cycle is repeated until it reproduces itself. The other cylinders are copies, shifted by the firing order.

```
work per cycle      W = ∮ p dV
torque              T = (W_all cylinders − friction) / 4π
mean eff. pressure  BMEP = 4π·T / V_swept
efficiency          η = work / (fuel mass × lower heating value)
```

## What to expect, and what it gets right

For the 1.5 litre four at full throttle the model gives about 125 N·m, a mean effective pressure of 10 to 11 bar, peak pressure near 60 bar about 14° after top dead centre, and a brake efficiency of 33 to 35 %. Those are typical of a simple naturally aspirated petrol engine. The diesel reaches 40 % and over 20 bar with boost. The 110 cc single gives about 9 N·m and 6 kW.

Fuels differ as they should: ethanol needs half as much again by volume, CNG and hydrogen displace air and lose torque, CNG emits about a fifth less CO₂ per kWh, and hydrogen burns several times faster and can run very lean.

## The crankshaft

*Torque through one cycle* adds the gas force and the inertia of each piston for all cylinders. *Shaking forces and rocking couples* are the sums of the pistons' inertia forces, once and twice per revolution, for the cylinder arrangement, before any counterweight. A straight six comes out at zero in all four; a four in line keeps its twice-per-turn force; a single shakes most.

## The sound

The sound is built from the calculated flow out of the exhaust valves (and a little of the intake), one pulse train per cylinder in firing order, left and right banks on left and right channels. It is not a recording. Pipes, silencers and resonances are not modelled, so it is rawer than a real car.

## Limits

- The gas in the cylinder has one temperature at each instant (a single zone). Real burnt gas is hotter than the average, so nitrogen oxides cannot be predicted and are not shown.
- No pressure waves in the intake and exhaust pipes. Real engines use them to gain 10 % or more torque at a chosen speed, so sporty engines are underrated here.
- The turbocharger is a set boost pressure with matching back-pressure, not a machine with its own lag.
- Fuel is taken to be vapour as it enters; the cooling effect of evaporating fuel (large for ethanol) is left out.
- Petrol is represented by iso-octane, diesel by the NASA model fuel C₁₂H₂₃, CNG by methane, LPG by 60 % propane and 40 % butane.
- Cold starts, oil, wear and emissions after-treatment are outside the model.

## Sources

- J. B. Heywood, *Internal Combustion Engine Fundamentals*, 2nd ed., McGraw-Hill, 2018.
- G. Woschni, "A universally applicable equation for the instantaneous heat transfer coefficient in the internal combustion engine", SAE Paper 670931, 1967.
- A. M. Douaud, P. Eyzat, "Four-octane-number method for predicting the anti-knock behavior of fuels and engines", SAE Paper 780080, 1978.
- J. C. Livengood, P. C. Wu, "Correlation of autoignition phenomena in internal combustion engines and rapid compression machines", Fifth Symposium (International) on Combustion, 1955.
- M. Metghalchi, J. C. Keck, "Burning velocities of mixtures of air with methanol, isooctane, and indolene at high pressure and temperature", Combustion and Flame 48, 1982.
- H. O. Hardenberg, F. W. Hase, "An empirical formula for computing the pressure rise delay of a fuel from its cetane number and from the relevant parameters of direct-injection diesel engines", SAE Paper 790493, 1979.
- N. Watson, A. D. Pilley, M. Marzouk, "A combustion correlation for diesel engine simulation", SAE Paper 800029, 1980.
- S. K. Chen, P. F. Flynn, "Development of a single cylinder compression ignition research engine", SAE Paper 650733, 1965.
- B. J. McBride, S. Gordon, M. A. Reno, NASA TM-4513, 1993 (thermodynamic data).
