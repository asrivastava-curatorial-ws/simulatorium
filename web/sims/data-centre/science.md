## Power usage effectiveness

```
PUE = all the power the site draws ÷ the power that reaches the servers
```

A PUE of 1.5 means that for every 2 kW of computing another 1 kW goes on cooling and losses. Old server rooms run at 2 or worse; a well-run modern hall manages 1.2 to 1.4; the best large sites report about 1.1.

## What is modelled

- **Servers.** Each rack draws its idle power (45 % of full) plus a share that grows with how busy it is. Above 25 °C at the inlet the servers' own fans speed up: 1.2 % more power for each degree.
- **UPS.** A double-conversion uninterruptible supply loses a fixed amount, an amount proportional to the load and an amount proportional to its square, which gives the familiar curve: about 96.5 % efficient above half load, much worse when lightly loaded. This is why 2N systems, which run every module below half load, cost efficiency. Eco mode bypasses the conversion while the grid is clean.
- **Air.** Every watt that enters the hall leaves as heat. The airflow needed is heat ÷ (density × specific heat × temperature rise). With enclosed aisles the air warms by 12 K through the racks; in an open room cold and hot air mix, the usable rise is about 7.5 K, far more air must be moved, and the servers draw in air about 4 K warmer than supplied. Fan power follows the cube of fan speed, so spare air handlers that share the work *save* energy.
- **Chillers.** The coefficient of performance is taken as 55 % of the ideal (Carnot) value between the evaporator, 3 K below the chilled water, and the condenser: 10 K above the outdoor wet-bulb temperature with cooling towers, 12 K above the dry-bulb temperature for air-cooled machines. Warmer chilled water and cooler weather both help.
- **Free cooling.** With an economiser, towers (or dry coolers) cool the water directly whenever they can make it cold enough, wholly or in part.
- **Liquid cooling** takes 70 % of the servers' heat away in a warm-water loop that needs only pumps and outdoor coolers.
- **Water.** Cooling towers reject heat by evaporation: 2,450 kJ for each litre, plus a quarter more for blow-down.
- **Wet-bulb temperature** from Stull's formula.

## The drills

When the grid fails the batteries carry the servers; the generators take 15 seconds to start and accept load; the chillers need four minutes to restart. Meanwhile the heat goes into the air, the servers and the building, about 150 kJ per kelvin for each rack (110 with enclosed aisles), so a 6 kW rack warms its surroundings by roughly 2.5 K a minute and a 20 kW rack by 10. At 40 °C the servers shut themselves down. Fans on the UPS and a tank of chilled water buy time.

## Tiers

The Uptime Institute's four tiers describe how much spare capacity and how many independent paths a site has. The availability figures usually quoted with them (99.671 %, 99.741 %, 99.982 % and 99.995 %) are shown as a guide. They are not a calculation of this design.

## A year

The annual figures run the site through one day in each month in a simplified climate: a yearly and a daily swing of temperature around a mean, with humidity following the time of day, and a workload that peaks in the late afternoon. The four climates are typical patterns, not weather records. The default electricity price is ₹ 8.50 per kWh and the default grid carbon intensity 0.71 kg CO₂ per kWh, the Central Electricity Authority's average for India; change both under *Money and carbon*.

## Limits

- Steady-state energy balances with rule-of-thumb equipment (approach temperatures, fan and pump shares). A real design is tuned to its hardware.
- One temperature for the whole hall, with a little variation drawn in for effect. Real halls have hot spots.
- Humidity control, lighting schedules, office space, transformer losses upstream of the meter and the fuel burnt in generator tests are left out.
- The drills use a single heat capacity for the room. Real ride-through depends strongly on the room and on how the air moves once the fans stop.

## Sources

- The Green Grid, *PUE: A Comprehensive Examination of the Metric*, White Paper 49, 2012; ISO/IEC 30134-2:2016.
- ASHRAE Technical Committee 9.9, *Thermal Guidelines for Data Processing Environments*, 5th ed., 2021.
- R. Stull, "Wet-bulb temperature from relative humidity and air temperature", Journal of Applied Meteorology and Climatology 50, 2011.
- L. A. Barroso, U. Hölzle, P. Ranganathan, *The Datacenter as a Computer*, 3rd ed., Morgan & Claypool, 2018.
- Uptime Institute, *Data Center Site Infrastructure Tier Standard: Topology*.
- Central Electricity Authority, *CO₂ Baseline Database for the Indian Power Sector*.
- American Society of Heating, Refrigerating and Air-Conditioning Engineers, *ASHRAE Handbook: HVAC Systems and Equipment*.
