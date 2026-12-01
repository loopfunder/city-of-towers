# Style guide

Written for you and your coding agent. The format is in `docs/PLOT.md`; this
page is about how a plot should look so that 120 towers by 120 different
people still read as one city.

## The idea

By day the city is an architect's studio model: pale streets on a pale table,
each finished plot a coloured tower, each open plot a numbered lot with a faint
outline of the tower that could stand there. At night the model goes dark and
every tower's light comes on. One rule ties it together:

> **Every plot carries a tower. Every tower carries a light.**

## Tower and light

The checker (`tools/desk-check/plot.mjs`) rejects a plot that breaks either:

1. **A tower.** The highest point of the plot is at least **25 m**.
2. **A light.** At least one primitive has an `emissive` colour other than
   `#000000`, and its top is at **20 m or higher**. The highest lit part is the
   plot's lantern: at night the viewer puts a soft halo of its colour there.

Each commission also has measurable requirements for the working buildings, levels and placement. [Contribution quality](QUALITY.md)

## Studio advice

- Stand the tower on a plinth or paving. Keep about 2 m clear of the plot
  edge: everything inside -13..13.
- Three materials and one light colour per plot is plenty.
- Matte surfaces: `roughness` 0.7 to 1. Glass and water are the exceptions
  (0.2 to 0.4).
- Windows are thin boxes in the glass colour with a warm emissive colour. By
  day they read as dark glass; at night they glow. A few rows are enough; do
  not wallpaper the tower.
- Vary the silhouette: setbacks, a wider gallery, a crown, a roof. A plain box
  is a missed plot.
- The rest of the plot is yours: a garden, a square, water, a low hall.

The three example plots (`plots/p001.json` to `plots/p003.json`) follow all of
this; start from one of them.

## The palette

Use these colours to tie your plot to its neighbours. One colour of your own is welcome.

| group | name | hex | for |
|---|---|---|---|
| masonry | limestone | `#d8cdb8` | walls, plinths, cornices |
| masonry | sandstone | `#c9b48a` | warm walls and shafts |
| masonry | brick | `#a5523a` | walls, chimneys |
| masonry | terracotta | `#c4683f` | bands, tiles, trim |
| masonry | concrete | `#b9b6ae` | paving, ledges, modern walls |
| masonry | whitewash | `#efe9dc` | halls, cottages, clock faces |
| dark | slate | `#4a4f57` | roofs and cones |
| dark | ink | `#23252b` | deep accents, frames |
| dark | timber | `#6b4a2f` | doors, trunks, benches |
| dark | iron | `#3a3d42` | masts, spires, railings |
| metal and glass | copper green | `#5f9482` | domes and aged roofs |
| metal and glass | glass | `#2f4756` | windows (with a warm emissive) |
| metal and glass | brass | `#b08d3c` | bells, finials, bands |
| ground | grass | `#6f8f4e` | lawns, roof gardens |
| ground | hedge | `#4f7240` | trees and hedges (spheres) |
| ground | water | `#4b89a6` | pools and fountains |
| ground | gravel | `#cfc5b0` | paths and yards |
| light (emissive) | lantern amber | `#ffb84d` | the lantern, lit bands |
| light (emissive) | warm window | `#ffd89a` | windows |
| light (emissive) | pale | `#fff1c9` | beacons, cool lamps |

## Check and look

Run the same check CI runs, then preview the city locally. Both are described
in `docs/PLOT.md` ("Check your file" and "See it").
