## The model

A point mass on a rigid, massless rod of length L swings in a plane under gravity g, with an optional drag proportional to its angular velocity:

```
θ'' = −(g / L) · sin θ − b · θ'
```

The equation is integrated with the classical fourth-order Runge–Kutta method in steps of at most 1/240 s. Without drag, mechanical energy stays constant to better than 0.01 % over a minute (the **Energy kept** read-out shows it).

## The period

- Small-angle formula: T₀ = 2π √(L / g). It replaces sin θ by θ and is good to 1 % up to about 23°.
- Exact period of the undamped pendulum released from θ₀: T = T₀ / AGM(1, cos(θ₀ / 2)), where AGM is the arithmetic–geometric mean. At 90° it is 18 % longer than T₀, and it grows without limit as θ₀ approaches 180°.
- **Measured** is the time between two passes through the lowest point in the same direction.

## Limits

The rod has no mass and cannot bend, the pivot has no friction of its own, and the drag is linear in speed (real air drag on a fast bob grows roughly with the square of the speed).

## Sources

- L. D. Landau, E. M. Lifshitz, *Mechanics*, §11.
- Surface gravities: NASA Planetary Fact Sheets (Earth 9.81, Moon 1.62, Mars 3.72, Jupiter 24.79 m/s² at the cloud tops).
