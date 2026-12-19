# Custom Animations Folder (`animations/`)

Drop any downloaded **`.vrma`** (VRM Animation — recommended for VTubers) or animated **`.glb`** files directly into this folder, then list them in `manifest.json` like this:

```json
{
  "animations": [
    { "label": "Greeting", "file": "VRMA_02.vrma", "trigger": "wave" },
    { "label": "Peace Sign", "file": "VRMA_03.vrma", "trigger": "happy" }
  ]
}
```

You can also test any `.vrma` or `.glb` animation immediately without editing `manifest.json` using **Stage → Upload .VRMA / .GLB Animation** on the live site!

Note: Full-body skeletal animations (`.vrma`) require a **rigged `.vrm` avatar** loaded in **Stage**. Static unrigged `.glb` meshes (like the Sketchfab Bijou SleepSuit export) still use the built-in procedural gestures in `animations.js`.

## Where to get free animations
- **BOOTH (`.vrma`, best for VTubers):** https://booth.pm/en/browse/3D%20Motion%20&%20Animation?q=free+vrm
- **VRoid Project's 7 free starter `.vrma` files:** https://vroid.com/en/news/6HozzBIV0KkcKf9dc1fZGW
- **Mixamo (free mocap library, `.fbx`):** https://www.mixamo.com/ (export and convert to `.vrma` or `.glb` with Blender/VRM tools if using on a `.vrm` avatar)
