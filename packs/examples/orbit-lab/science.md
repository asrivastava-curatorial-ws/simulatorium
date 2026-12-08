## The model

The Earth is a point mass and the satellite feels only its gravity (Newton): acceleration = −μ·r/|r|³, with μ = GM = 398 600.4418 km³/s². The satellite starts moving at right angles to its radius. The orbit is then a conic section with the Earth at one focus:

- circular speed at distance r: √(μ/r); escape speed: √(2μ/r), exactly √2 times as much;
- for a closed orbit of semi-major axis a, the period is 2π√(a³/μ) (Kepler's third law);
- the energy per kilogram, v²/2 − μ/r, decides between ellipse (negative), parabola (zero) and hyperbola (positive).

The moving dot is advanced with the leapfrog method in steps of a small share of the local orbital time; the thin curve is the exact conic. They lie on top of each other, which is a check of the integration. A test compares periods and extreme distances with Kepler's laws.

## What is left out

The pull of the Moon and Sun, the flattening of the Earth (which slowly turns real orbits), air drag (which brings low satellites down within months or years), and the launch itself. The Earth's surface is only a grid; it turns once per sidereal day (86 164 s).

## Sources

- R. R. Bate, D. D. Mueller, J. E. White, *Fundamentals of Astrodynamics*, Dover, 1971.
- D. A. Vallado, *Fundamentals of Astrodynamics and Applications*, 4th ed., 2013 (constants of WGS 84).
