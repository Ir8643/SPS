# Credits

All third-party art in SPS is free to use. These packs are CC0 (public domain); credit is not required, but we give it gladly.

| What | Pack | Author | License |
| --- | --- | --- | --- |
| Player characters (soldier and enemy, with animations), guns, military props used in Outpost and Scrapyard | [Toon Shooter Game Kit](https://quaternius.com/) | Quaternius | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Buildings, cars and street props used in Downtown | [KayKit City Builder Bits 1.0](https://github.com/KayKit-Game-Assets/KayKit-City-Builder-Bits-1.0) | Kay Lousberg ([kaylousberg.com](https://www.kaylousberg.com)) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

The packed files in `apps/client/public/models/` are built from those packs by `scripts/assets/build-assets.mjs`,
which also writes the collision bounds in `packages/shared/src/props.gen.ts`. Optics (red dot, holo, iron sights) are drawn in code.
