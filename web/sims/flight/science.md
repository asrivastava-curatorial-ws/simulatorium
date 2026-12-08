## The aeroplane

A four-seat, high-wing trainer of the Cessna 172 class: 1,043 kg, a wing of 16.2 m² spanning 10.9 m, and a 160 horsepower (119 kW) engine driving a fixed-pitch propeller.

## The flight model

The aeroplane is a rigid body free to move and turn in every direction (six degrees of freedom). One hundred and twenty times a second the model works out the forces and moments on it and moves it on:

- **Air.** Density, pressure and temperature of the standard atmosphere at the aeroplane's height, with an optional temperature offset and a steady wind.
- **Wing and tail.** Lift, drag, side force and the three turning moments come from *stability derivatives*: how each coefficient changes with angle of attack, sideslip, the three rotation rates and the three control surfaces. The values are the published set for this type (Roskam). For example, lift coefficient C_L = 0.31 + 4.6·α (α in radians), and pitching moment C_m = −0.015 − 0.89·α − 12.4·q̂ − 1.28·δ_e.
- **Stall.** Past about 15.5° the lift no longer follows the straight line: it blends over two degrees into the lift of a flat plate, the drag rises steeply, the nose drops and the ailerons lose half their grip.
- **Flaps** add lift and drag and lower the stalling angle a little.
- **Ground effect.** Within a wingspan of the runway the drag due to lift falls, which is why the aeroplane floats before it touches.
- **Propeller.** Thrust from momentum theory: shaft power × blade efficiency = thrust × (airspeed + the speed the propeller adds to the air). Power falls with air density, and a fixed-pitch propeller cannot take full power until the aeroplane is moving fast. The propeller also twists the aeroplane to the left at high power and low speed, so a take-off needs right rudder.
- **Wheels.** Three spring-and-damper legs with rolling friction, brakes on the main wheels, sideways grip and a steerable nose wheel.

```
m·dv/dt = F_air + F_thrust + F_wheels + m·g          (forces)
I·dω/dt = M − ω × (I·ω)                              (moments)
lift = ½·ρ·V²·S·C_L        drag = ½·ρ·V²·S·C_D       C_D = 0.034 + flaps + 0.058·C_L²
```

## How it compares with the real aeroplane

| | This model | Pilot's handbook, 1,043 kg, sea level |
|---|---|---|
| Top speed | 121 kt | 122–125 kt |
| Stalling speed, flaps up | about 50 kt | 47–51 kt |
| Stalling speed, full flap | about 44 kt | 41–47 kt |
| Best rate of climb | 750 ft/min at 75 kt | 770 ft/min at 73–79 kt |
| Best glide | 9.5 : 1 at 68 kt | about 9 : 1 at 65 kt |
| Take-off run | about 300 m | 245 m |
| Take-off run at Leh, 3,256 m | about 890 m | not permitted at this weight by most handbooks |

A banked turn at 30° comes out at the textbook rate, g·tan(30°)/V, and the slow nose-up, nose-down oscillation after a disturbance (the phugoid) takes 26 seconds, as theory predicts for this speed.

## The instruments

Airspeed (knots, indicated: what the wing feels), attitude, altitude above sea level, turn coordinator with slip ball, heading, vertical speed and engine speed, with flap, throttle and trim indicators and a stall-warning lamp. The four lights beside the runway are a precision approach path indicator set for a 3° approach.

## Limits

- The world is flat, with one runway (09/27, 1,200 m). Hills on the horizon are scenery and stay out of reach.
- No turbulence, wind shear, clouds to fly through, icing or failures. The wind is steady.
- Spins are not modelled faithfully: the stall is the same on both wings.
- Engine speed on the dial is indicative; mixture, carburettor heat and magnetos are left out.
- Altitude is true height above sea level; there is no altimeter setting.
- The derivatives are those of one flight condition (cruise). Real ones change somewhat with speed and flap setting.

This is a teaching tool. It is not approved for flight training and must not be used to learn procedures for a real aircraft.

## Sources

- J. Roskam, *Airplane Flight Dynamics and Automatic Flight Controls*, Part I, DARcorporation, 1995: stability and control derivatives of the Cessna 172.
- B. L. Stevens, F. L. Lewis, E. N. Johnson, *Aircraft Control and Simulation*, 3rd ed., Wiley, 2016: equations of motion.
- R. W. Beard, T. W. McLain, *Small Unmanned Aircraft: Theory and Practice*, Princeton, 2012: blending of the lift curve through the stall.
- B. W. McCormick, *Aerodynamics, Aeronautics and Flight Mechanics*, 2nd ed., Wiley, 1995: propeller momentum theory, ground effect.
- Cessna Aircraft Company, *Pilot's Operating Handbook, Skyhawk 172N*, 1978: performance figures for comparison.
- *U.S. Standard Atmosphere, 1976*.
