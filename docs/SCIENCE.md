# How accurate is it?

Every simulation in Simulatorium is a **teaching model**: it computes its numbers from published physics and engineering data, says what it leaves out, and is tested against values you can look up. None of them is a design tool, an operator-training simulator or a source of medical advice.

Three rules hold throughout.

1. **The model is separate from the picture.** Each simulation keeps its physics in its own module (`web/sims/<id>/model.js`, `engine.js`, …) with no drawing in it, in SI units, with named constants.
2. **Each simulation documents itself.** Its *Science and sources* page (the file `science.md` in its folder) gives the equations or method, the data and where they come from, and a list headed *Limits*.
3. **The claims are tested.** `npm test` runs the models without a screen and compares them with reference values. The table below says what is compared. If a model is changed so that it stops agreeing, the test fails.

## What each simulation computes, and what it is checked against

| Simulation | The model | Checked in `tests/` against | Not modelled |
| --- | --- | --- | --- |
| **Anatomical Atlas** | Not a computation: 3D models from Z-Anatomy / BodyParts3D, the Human Reference Atlas and a scanned bone set, with the names their sources give them | file fingerprints (`MODEL-SHA256SUMS.txt`); the catalogue against the model files | one adult male reference body, with female organs from the Human Reference Atlas; no variation, pathology or function |
| **Nuclear Power Plant** (PHWR-700, VVER-1000) | Point kinetics with six delayed-neutron groups; Doppler, coolant, void and xenon reactivity; decay heat; lumped heat transport, steam generators and turbine; shutdown and emergency cooling systems | the in-hour equation; the Untermyer–Weills decay-heat curve; xenon peak times; VVER steam flow at the design point; the sign of the void effect in each type; the order of events in the accident scenarios | spatial flux shape, burn-up, detailed thermal-hydraulics; containment and fuel melting (the run stops at 1200 °C cladding) |
| **Heavy Water Plant** (H₂S–water, NH₃–H₂) | Equilibrium-stage exchange towers with published separation factors, solved implicitly; dual-temperature and monothermal flowsheets; final distillation | separation factors at the published temperatures; conservation of deuterium; recovery; the limits on the gas-to-liquid ratio; the plate count of final distillation | real tray efficiency, humidification, later stages; plant energy use |
| **Dam and Hydroelectric Plant** (Francis, Pelton, Kaplan) | Reservoir balance, gated spillway, penstock with water inertia (water hammer), turbine efficiency curves, governor and island grid | P = η·ρ·g·Q·H at rated conditions; specific speed of each machine; the weir law; conservation of water; governor recovery after load steps | measured hill charts, cavitation, elastic pressure waves, a multi-machine grid |
| **Piston Engine** (eight engines, four fuels) | Crank-angle model of one cylinder: valve flow, Wiebe and diesel burn laws, Woschni heat loss, equilibrium burnt gas, knock integral, friction; crankshaft balance | torque, peak pressure and efficiency of a typical petrol four; best spark timing; knock with compression and octane; stoichiometric ratios and heating values; textbook balance results | intake and exhaust pressure waves, turbocharger dynamics, emissions |
| **Rocket Engine** (design your own, Vikas, CE-20, RS-25, F-1, RD-180) | Chemical equilibrium by Gibbs minimisation from NASA polynomials; isentropic nozzle, shifting or frozen; flow separation; turbopump power | Sutton and Biblarz's reference propellant combinations; published thrust and specific impulse of the real engines (the ideal values lie a few per cent above, as they should); sonic throat | two- and three-dimensional losses, cooling, start-up, instability, soot |
| **Flight Simulator** (a four-seat trainer of the Cessna 172 class) | Six-degrees-of-freedom rigid body with published stability and control derivatives, propeller, landing gear, wind, the standard atmosphere | handbook climb, cruise and stall speeds; phugoid period; turn rate and load factor at 30° bank; take-off run at sea level and at altitude | a flat world with one runway; no turbulence, failures or icing; spins are not faithful |
| **Planetarium** | Star places and colours from the XHIP catalogue, with precession; Sun, Moon and planets from Astronomy Engine; rising and setting with refraction at the horizon | noon height of the Sun at Bengaluru and Ujjain through the year; sunrise and sunset; Moon and planets; dated eclipses; places and colours of bright stars | proper motion of the stars; refraction in the picture; planets are drawn as points; no weather or light pollution |
| **Data Centre** | Steady-state energy balance from the grid to heat rejection: servers, UPS, air, chillers, economiser, liquid cooling, water; ride-through drills | that the parts add up to the whole and heat out equals power in; the direction and size of the well-known savings; Stull's wet-bulb formula; a year in four climates | airflow in the hall, hot spots, humidity control |
| **Git** | A model of Git's object store, index and working folder, with real three-way merges, rebase, remotes and reflog | what Git itself prints and does in the same situations (merge results, conflict markers, refusals) | packfiles, hooks, submodules, signing; a subset of options |
| **Docker** | Images as shared layers, a build cache, containers with their own layer, volumes, networks with name lookup, Compose | layer sharing and sizes; cache behaviour; name lookup only on user networks; what survives removal | real isolation, resource limits, registries beyond a small sample |
| **Kubernetes** | Control loops of a small cluster: Deployments and ReplicaSets with rolling updates, scheduler, kubelets, node lifecycle, Services, autoscaler | the documented rules: surge and unavailability during an update, the node grace period and eviction delay, the autoscaler's scale-down window | networking, storage, most resource kinds |
| **Database** | A SQL parser and executor, B+tree indexes, a planner with EXPLAIN, transactions with snapshots and row locks, a write-ahead log with crash recovery | query answers against an independent calculation; tree invariants through thousands of changes; after random crashes exactly the committed data remains | a cost-based optimiser, most of SQL beyond the common core |

Shared data: the gas properties are NASA seven-coefficient polynomials (McBride, Gordon and Reno, 1993), tested through enthalpies of formation and adiabatic flame temperatures; steam on the saturation line follows IAPWS-IF97, tested against its check values; the atmosphere is the U.S. Standard Atmosphere 1976.

## What "accurate" means here

- A quantity shown on a read-out comes from the model, not from an animation. Where a picture is schematic (a flame, a flow arrow, the size of a pipe), the simulation's page says so.
- Agreement is with the **published value for the stated conditions**, within a tolerance that is written in the test. For example, the rocket engine's ideal specific impulse is expected to lie *above* the measured one by the few per cent that real losses take.
- Plant data are representative published figures, rounded. Real plants differ in detail, and some real figures are not public.
- The computing simulators imitate documented behaviour. They do not contain or run the real programs, and they cover the commands their lessons need plus a margin, not everything.

## If you find an error

Open an issue at https://github.com/asrivastava-curatorial-ws/simulatorium/issues with the simulation, what it shows, what it should show, and a source. A correction comes with a test that would have caught it.
