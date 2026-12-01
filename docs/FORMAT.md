# City of Towers plot format

Each commission takes one UTF-8 JSON file in its numbered slot. The plot has an ID, title, optional author note and up to 64 primitives. Each primitive stands on its bottom centre. Its height extends along the positive y axis. Colours are six-digit hex strings, and a non-black emissive colour lights the solid at night.

The shape dimensions, rotation conventions, coordinate limits, text restrictions and a four-part syntax example are in the [plot reference](PLOT.md). The [JSON schema](../desk/plot.schema.json) describes the fields. The [quality guide](QUALITY.md) explains what the checker measures after it reads the geometry and includes complete studies at each tier.

## Your name on a City of Towers plot

City of Towers shows your public handle beside the accepted plot in the walkable 3D city. The credit stays with that plot and appears on your contributor page. The publication build reads the maker from the plot’s addition history. Put your description of the architecture in the author note.
