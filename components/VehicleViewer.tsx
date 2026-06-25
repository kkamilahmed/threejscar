"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Engine,
  Scene,
  ArcRotateCamera,
  HemisphericLight,
  DirectionalLight,
  CubeTexture,
  MeshBuilder,
  ImportMeshAsync,
  TransformNode,
  PBRMaterial,
  ShadowGenerator,
  Vector3,
  Color3,
  Color4,
  ImageProcessingConfiguration,
} from "@babylonjs/core";
// ShadowOnlyMaterial lives in the separate @babylonjs/materials package
// (it's a "community/extra" material, not part of core).
import { ShadowOnlyMaterial } from "@babylonjs/materials";
// Side-effect import: registers the glTF/GLB loader plugin with
// ImportMeshAsync. Without this, loading a .glb file fails — the core
// package only knows how to parse the format once this plugin exists.
import "@babylonjs/loaders/glTF";

// Path to the car model inside `public/`. ImportMeshAsync resolves this
// the same way the browser resolves any other asset URL, so it must
// start with "/" and match the actual file under public/models/.
const CAR_MODEL_URL = "/models/model.glb";

// The car is rescaled so its longest dimension equals this many scene
// units. Combined with the camera radius set in step 1 (8 units), this
// keeps any reasonably-proportioned car model framed nicely regardless
// of what scale it was originally exported at.
const TARGET_CAR_SIZE = 4;

// Identifies the car's paintable body material(s) by name rather than
// mesh name. Some models combine the whole body shell into one mesh
// split by material (this is the case for the bundled Bugatti — its
// body, glass, grilles, badges etc. are all primitives of a single
// "Paint_Geo_lodA" mesh), so matching by material name is the more
// reliable signal across different model exports. Case-insensitive so
// it survives minor naming variations between artists/exporters.
// "Coloured" is this model's separate material slot for the lower
// bumper insert — a second paint zone that's still body color, not an
// independent material — so it tracks the same swatch as "Car Paint".
const BODY_PAINT_MATERIAL_PATTERN = /car paint|^coloured$/i;

// "Pearl White" — a near-white with a faint warm tint rather than a
// flat, clinical (1, 1, 1), which would look chalky under the HDRI.
// Matches the "Pearl White" swatch hex in ColorPicker.tsx — kept as a
// hex string and run through the same conversion as every other
// swatch so the default body color and clicking this swatch produce
// an identical result.
const PEARL_WHITE_HEX = "#F0F0EB";

// Hex colors (from <input type="color">, CSS, or this app's swatch
// palette) are sRGB/gamma-space values, but PBRMaterial.albedoColor
// expects linear space — that's the convention glTF's baseColorFactor
// uses, and what Babylon's PBR pipeline assumes. Skipping this
// conversion doesn't error, it just silently shifts every mid-tone
// color lighter and less saturated (a "Racing Red" rendering as pink
// is exactly this bug).
function hexToAlbedoColor(hex: string): Color3 {
  return Color3.FromHexString(hex).toLinearSpace();
}

// This particular GLB's non-paint materials (glass, wheels, rims, chrome
// trim, grilles, calipers) all import as untouched glTF defaults — no
// albedo, no roughness, nothing — because the source Blender file
// referenced image textures that were never assigned (the bundled
// asset is a placeholder/proxy export, not a fully textured one; those
// slots show up as solid magenta "missing texture" in Blender itself).
// Left alone they all render as flat, fully-rough white plastic. Each
// rule below hand-authors a plausible look for one material family,
// matched by name against the same untouched materials the loader
// already wired up. Order matters only where one name could match two
// patterns (GlassRed vs. the general glass pattern).
const MATERIAL_LOOK_OVERRIDES: { pattern: RegExp; configure: (material: PBRMaterial) => void }[] = [
  {
    // Tail/brake light lens — tinted red, semi-transparent.
    pattern: /glassred/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#3a0508");
      material.alpha = 0.55;
      material.metallic = 0;
      material.roughness = 0.15;
    },
  },
  {
    // Windshield/window glass. A light, near-fully-transparent tint
    // looked right head-on, but a low-roughness dielectric surface's
    // Fresnel reflectance climbs sharply toward grazing angles — at a
    // windshield's steep rake that reflects the bright studio
    // environment straight at the camera, which combined with a light
    // base color washed the whole windshield out to flat white. Real
    // automotive glass is dark-tinted for exactly this reason: a dark
    // base color keeps it reading as glass (glossy, reflective) even
    // when that grazing-angle reflection is at its strongest, instead
    // of blowing out to white.
    pattern: /glass/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#0c1316");
      material.alpha = 0.75;
      material.metallic = 0;
      material.roughness = 0.08;
    },
  },
  {
    pattern: /^chrome$/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#e9e9ea");
      material.metallic = 1;
      material.roughness = 0.05;
    },
  },
  {
    // Outer alloy rim.
    pattern: /rim/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#c7c7cc");
      material.metallic = 0.9;
      material.roughness = 0.25;
    },
  },
  {
    // Tire/hub — dark, mostly non-metallic rubber-and-metal mix.
    pattern: /wheel/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#1c1c1e");
      material.metallic = 0.1;
      material.roughness = 0.55;
    },
  },
  {
    pattern: /grille/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#16161a");
      material.metallic = 0.6;
      material.roughness = 0.4;
    },
  },
  {
    // Brake caliper — the classic bright accent color sports cars use.
    pattern: /caliper/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#b40d2c");
      material.metallic = 0.3;
      material.roughness = 0.35;
    },
  },
  {
    // Badges/emblems — small chrome-like accents.
    pattern: /badge/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#e9e9ea");
      material.metallic = 1;
      material.roughness = 0.1;
    },
  },
  {
    // Underbody/structural shell — not body paint, stays dark regardless
    // of the selected color so it reads as chassis, not a paint defect.
    pattern: /^base$/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#0c0c0e");
      material.metallic = 0.2;
      material.roughness = 0.6;
    },
  },
  {
    // Exposed carbon fibre trim (splitter/diffuser fins, etc). The glTF
    // already carries this one's roughness/metallic factors — just the
    // base color was left at the default white, which is what made the
    // diffuser blades look like bare white plastic.
    pattern: /carbon fibre/i,
    configure: (material) => {
      material.albedoColor = hexToAlbedoColor("#15151a");
    },
  },
];

// Imperative API exposed to the parent page so the color/finish picker
// UI (a separate component, outside the canvas) can drive the 3D scene
// without either side needing to know about the other's internals.
export interface VehicleViewerHandle {
  setBodyColor: (hex: string) => void;
}

interface VehicleViewerProps {
  onReady?: (handle: VehicleViewerHandle) => void;
}

/**
 * Core Babylon.js scene for the vehicle configurator.
 *
 * STEP 1: engine, showroom-style camera, studio key/fill lights.
 * STEP 2: HDRI environment map for PBR reflections.
 * STEP 3: load the GLB car model, auto-center/scale it, loading spinner
 * while it fetches.
 * STEP 4: PBR car body material (Pearl White default, clearcoat) and
 * an `onReady` handle so an external color picker can change it.
 * STEP 5: soft contact shadow via ShadowGenerator + an invisible
 * ShadowOnlyMaterial ground plane (this step).
 * Finish-type (gloss/matte/satin/chrome) toggle comes next.
 * This file is meant to be extended in place.
 */
export default function VehicleViewer({ onReady }: VehicleViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Holds whichever materials were detected as "body paint" so the
  // color picker UI can reach in and mutate them without re-running
  // mesh detection.
  const bodyPaintMaterialsRef = useRef<PBRMaterial[]>([]);
  // The color the body *should* be, independent of whether the model
  // has finished loading yet. Clicking a swatch while the car is still
  // loading updates this immediately; once bodyPaintMaterials are found,
  // they're painted with whatever this currently holds.
  const desiredColorRef = useRef<Color3>(hexToAlbedoColor(PEARL_WHITE_HEX));

  // Stable across renders (only touches refs), so it's safe to hand to
  // the parent once and never again — no re-subscription juggling.
  const setBodyColor = useCallback((hex: string) => {
    desiredColorRef.current = hexToAlbedoColor(hex);
    bodyPaintMaterialsRef.current.forEach((material) => {
      material.albedoColor = desiredColorRef.current.clone();
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // --- Engine & Scene ----------------------------------------------
    // `antialias: true` smooths edges; this is a small scene (one car)
    // so the cost is negligible.
    const engine = new Engine(canvas, true, {
      preserveDrawingBuffer: true,
      stencil: true,
      antialias: true,
    });

    const scene = new Scene(engine);
    // Charcoal-grey "showroom" background instead of near-black so the
    // car doesn't float in a dead void — flat black read as an empty
    // canvas rather than a studio backdrop.
    scene.clearColor = new Color4(0.13, 0.13, 0.15, 1);

    // Without tone mapping, any linear color value over 1.0 (bright
    // specular highlights, the IBL reflections on the clearcoat paint)
    // hard-clips straight to flat white instead of rolling off — that's
    // what was making the car read as a blown-out, detail-less "ghost"
    // render. ACES rolls those highlights off smoothly so the paint's
    // shading and reflections stay visible instead of clipping.
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    scene.imageProcessingConfiguration.exposure = 1.1;
    scene.imageProcessingConfiguration.contrast = 1.2;

    // Hand the color-control API to the parent as soon as it exists —
    // it only touches refs, so it works whether or not the model (or
    // even the rest of the scene) has finished loading yet.
    onReady?.({ setBodyColor });

    // --- Camera --------------------------------------------------------
    // ArcRotateCamera orbits a fixed target point (the car). Angles are
    // in radians: alpha = horizontal angle, beta = vertical angle.
    // alpha = -Math.PI / 2.5 and beta = Math.PI / 2.5 together produce a
    // 3/4 front angle — the classic "hero shot" angle for car photography.
    const camera = new ArcRotateCamera(
      "camera",
      -Math.PI / 2.5,
      Math.PI / 2.5,
      // Radius relative to TARGET_CAR_SIZE (4) — 1.35x the car's longest
      // dimension is a closer hero-shot framing than the original 1.5x,
      // which left too much dead space around the car. The target is
      // recentered on the car's vertical midpoint once it loads (below),
      // so the car doesn't sit low in frame the way it used to.
      TARGET_CAR_SIZE * 1.35,
      Vector3.Zero(),
      scene
    );
    camera.attachControl(canvas, true);

    // Zoom limits — stops users from clipping into the model or zooming
    // out into nothing.
    camera.lowerRadiusLimit = TARGET_CAR_SIZE * 0.7;
    camera.upperRadiusLimit = TARGET_CAR_SIZE * 4;

    // Vertical rotation limits — beta is measured from the top pole (0)
    // down to the bottom pole (PI). Capping the lower bound just above
    // PI/2 keeps the camera from ever dipping below ground level and
    // looking up at the car from underneath.
    camera.lowerBetaLimit = 0.1;
    camera.upperBetaLimit = Math.PI / 2.1;

    // Smooth orbiting/zooming: inertia keeps motion gliding after the
    // user releases the mouse, and the "panning"/wheel deceleration
    // constants control how quickly that glide settles.
    camera.inertia = 0.85;
    camera.angularSensibilityX = 1500;
    camera.angularSensibilityY = 1500;
    camera.wheelDeltaPercentage = 0.01;
    camera.pinchDeltaPercentage = 0.01;

    // --- Lighting --------------------------------------------------------
    // Key light: simulates a strong studio light from the upper-left,
    // the primary source of highlights and shadow direction.
    const keyLight = new DirectionalLight(
      "keyLight",
      new Vector3(-1, -2, -1),
      scene
    );
    keyLight.intensity = 1.5;
    keyLight.position = new Vector3(10, 15, 10);

    // Fill light: soft, low-intensity light from the right side that
    // lifts shadows the key light casts, mimicking a studio bounce card
    // or secondary softbox. Hemispheric gives a gentle ambient-style
    // fill rather than a hard directional shadow. Kept dimmer than the
    // key light so the scene still has contrast instead of looking flat.
    const fillLight = new HemisphericLight(
      "fillLight",
      new Vector3(1, 0.5, -0.5),
      scene
    );
    fillLight.intensity = 0.4;
    fillLight.groundColor = new Color3(0.1, 0.1, 0.12);

    // Rim light: a dim light from behind/opposite the key light traces
    // a bright edge along the car's silhouette, the classic studio trick
    // for separating a glossy subject from a dark backdrop.
    const rimLight = new DirectionalLight(
      "rimLight",
      new Vector3(1, -0.3, 1),
      scene
    );
    rimLight.intensity = 0.4;
    rimLight.position = new Vector3(-10, 8, -10);

    // --- Environment (HDRI) ---------------------------------------------
    // `scene.environmentTexture` drives image-based lighting: it's what
    // makes PBR car paint (added in a later step) show soft reflections
    // of a "room" instead of looking flat and matte. This is separate
    // from the visible background — there's no skybox mesh here, so the
    // dark `clearColor` set above still shows as the backdrop. The env
    // texture is only used for lighting/reflection math.
    //
    // Using Babylon's own hosted studio HDRI for now so this runs with
    // zero asset setup. To swap in a free Poly Haven HDRI instead:
    //   1. Download any HDRI from https://polyhaven.com/hdris (the
    //      small studio/workshop ones look great on cars).
    //   2. Convert it to .env using Babylon's free Sandbox tool —
    //      drag the .hdr file onto https://sandbox.babylonjs.com and
    //      use "File > Export Environment" — or the IBL tool.
    //   3. Save the result as public/environment/studio.env
    //   4. Replace the URL below with "/environment/studio.env"
    const envTexture = CubeTexture.CreateFromPrefilteredData(
      "https://assets.babylonjs.com/environments/environmentSpecular.env",
      scene
    );
    scene.environmentTexture = envTexture;
    // Reflection strength on PBR materials. Pushed above the 1.0 neutral
    // default so the clearcoat car paint actually shows visible studio
    // reflections instead of reading as flat/chalky.
    scene.environmentIntensity = 1.15;

    // --- Ground plane & shadow --------------------------------------------
    // ShadowOnlyMaterial renders fully transparent everywhere except the
    // pixels falling inside a shadow — that's what makes this ground
    // plane act "invisible" while still showing a contact shadow under
    // the car. (It needs `isVisible` to stay true/default — if it were
    // false, Babylon would skip rendering the mesh entirely, shadow
    // included.)
    const ground = MeshBuilder.CreateGround(
      "ground",
      { width: 30, height: 30 },
      scene
    );
    ground.receiveShadows = true;
    const groundMaterial = new ShadowOnlyMaterial("groundShadowMaterial", scene);
    groundMaterial.activeLight = keyLight;
    ground.material = groundMaterial;

    // ShadowGenerator renders the scene from the key light's point of
    // view into a depth map, which is what `receiveShadows` meshes sample
    // against. Directional/spot lights only — this is why the key light
    // (not the hemispheric fill) is the one driving shadows here.
    const shadowGenerator = new ShadowGenerator(1024, keyLight);
    // Blurred exponential shadow maps give soft-edged shadows instead of
    // a hard, aliased silhouette — closer to a real studio contact shadow.
    shadowGenerator.useBlurExponentialShadowMap = true;
    shadowGenerator.blurKernel = 32;
    // 0 = fully opaque black shadow, 1 = no shadow at all. A soft studio
    // contact shadow reads as dark grey, not a black cutout.
    shadowGenerator.darkness = 0.35;

    // --- Load the GLB car model -------------------------------------------
    let disposed = false;

    ImportMeshAsync(CAR_MODEL_URL, scene)
      .then((result) => {
        if (disposed) {
          // Component unmounted mid-load — discard what just loaded
          // instead of touching state or meshes that are gone.
          result.meshes.forEach((mesh) => mesh.dispose());
          return;
        }

        if (result.meshes.length === 0) {
          // A loader can resolve successfully on a file that parses
          // fine but contains zero mesh geometry (e.g. an FBX/glTF
          // export that only included cameras, lights, or empty
          // locators). That's a real, recurring asset-pipeline mistake,
          // not a hypothetical — worth a specific message rather than
          // letting the next line throw a cryptic TypeError.
          throw new Error(
            "Model file loaded but contains no mesh geometry — re-export it with the car mesh included."
          );
        }

        // glTF always wraps everything in a synthetic "__root__"
        // transform node, but other formats (FBX, OBJ) don't guarantee
        // that. Creating our own wrapper and reparenting whatever
        // top-level meshes came back makes centering/scaling work the
        // same way regardless of which loader produced the result.
        const root = new TransformNode("carRoot", scene);
        result.meshes
          .filter((mesh) => !mesh.parent)
          .forEach((mesh) => (mesh.parent = root));
        root.computeWorldMatrix(true);

        // Measure the model as imported, then scale its longest
        // dimension to TARGET_CAR_SIZE. This makes the demo work the
        // same way regardless of what units the source file used.
        const { min: rawMin, max: rawMax } = root.getHierarchyBoundingVectors(true);
        const rawSize = rawMax.subtract(rawMin);
        const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
        const scale = maxDim > 0 ? TARGET_CAR_SIZE / maxDim : 1;
        root.scaling.scaleInPlace(scale);

        // Re-measure post-scale to get accurate world-space bounds, then
        // center the model on X/Z and drop it so its lowest point sits
        // exactly at y = 0 (on the ground plane).
        root.computeWorldMatrix(true);
        const { min, max } = root.getHierarchyBoundingVectors(true);
        const center = min.add(max).scale(0.5);
        root.position.x -= center.x;
        root.position.z -= center.z;
        root.position.y -= min.y;

        // Point the camera at the car's vertical midpoint rather than
        // its ground-contact point (the default Vector3.Zero() target).
        // Targeting the ground left the whole car sitting low in frame
        // with a band of dead space above it; this centers it properly.
        camera.target = new Vector3(0, (max.y - min.y) / 2, 0);

        // --- Shadow casters --------------------------------------------
        // Every real mesh in the car casts the contact shadow onto the
        // ground. `includeDescendants: false` because we're already
        // iterating the full flat mesh list ourselves — no need for
        // addShadowCaster to walk children too. Skip zero-vertex meshes
        // (the kind of empty locator/helper nodes that show up in rigged
        // exports) since they have no geometry to cast anything.
        result.meshes
          .filter((mesh) => mesh.getTotalVertices() > 0)
          .forEach((mesh) => shadowGenerator.addShadowCaster(mesh, false));

        // --- PBR car body material -----------------------------------
        // glTF's metallic-roughness workflow maps directly to Babylon's
        // PBRMaterial, so every material in this file already imported
        // as one — the body paint slots just came in as untouched
        // placeholders (no albedo/roughness/metallic set at all). We
        // find them by name and configure them in place rather than
        // building new materials, so we don't have to dispose/replace
        // anything the loader already wired up correctly (UVs, double
        // sidedness, etc.).
        const seen = new Map<number, PBRMaterial>();
        result.meshes.forEach((mesh) => {
          const material = mesh.material;
          if (
            material instanceof PBRMaterial &&
            BODY_PAINT_MATERIAL_PATTERN.test(material.name)
          ) {
            seen.set(material.uniqueId, material);
          }
        });
        const bodyPaintMaterials = Array.from(seen.values());

        if (bodyPaintMaterials.length === 0) {
          console.warn(
            `No material name matched ${BODY_PAINT_MATERIAL_PATTERN} — the color picker (next step) will have nothing to act on. Check the actual material names in this GLB.`
          );
        }

        bodyPaintMaterials.forEach((material) => {
          material.albedoColor = desiredColorRef.current.clone();
          material.metallic = 0.0;
          material.roughness = 0.1;
          // Clear coat simulates the lacquer top layer real automotive
          // paint is sprayed with — without it, a flat metallic/rough
          // PBR surface reads as painted plastic, not car paint.
          material.clearCoat.isEnabled = true;
          material.clearCoat.intensity = 1.0;
          material.clearCoat.roughness = 0.05;
        });

        bodyPaintMaterialsRef.current = bodyPaintMaterials;

        // --- Look overrides for the model's other untouched materials --
        // Same idea as the body paint block above, but for every other
        // material family that imported as a blank glTF default (see
        // MATERIAL_LOOK_OVERRIDES for why). Skips anything already
        // claimed as body paint so the two configuration passes don't
        // fight over the same material.
        const seenOtherMaterials = new Map<number, PBRMaterial>();
        result.meshes.forEach((mesh) => {
          const material = mesh.material;
          if (
            material instanceof PBRMaterial &&
            !BODY_PAINT_MATERIAL_PATTERN.test(material.name)
          ) {
            seenOtherMaterials.set(material.uniqueId, material);
          }
        });
        seenOtherMaterials.forEach((material) => {
          const rule = MATERIAL_LOOK_OVERRIDES.find((candidate) =>
            candidate.pattern.test(material.name)
          );
          rule?.configure(material);
        });

        setIsLoading(false);
      })
      .catch((error) => {
        if (disposed) return;
        console.error("Failed to load car model:", error);
        setLoadError(
          error instanceof Error
            ? error.message
            : "Couldn't load the car model."
        );
        setIsLoading(false);
      });

    // --- Render loop & resize handling ---------------------------------
    engine.runRenderLoop(() => {
      scene.render();
    });

    const handleResize = () => engine.resize();
    window.addEventListener("resize", handleResize);

    // --- Cleanup ---------------------------------------------------------
    // Critical for Next.js dev (fast refresh / route changes) and for
    // any future page that mounts/unmounts this component repeatedly —
    // without this, Babylon engines pile up and leak GPU memory.
    return () => {
      disposed = true;
      window.removeEventListener("resize", handleResize);
      scene.dispose();
      engine.dispose();
    };
  }, []);

  return (
    <div className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        className="h-full w-full outline-none"
        // touch-action: none prevents mobile browsers from intercepting
        // drag gestures meant for camera orbiting.
        style={{ touchAction: "none" }}
      />

      {isLoading && !loadError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-white/20 border-t-white" />
        </div>
      )}

      {loadError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <p className="rounded bg-black/70 px-4 py-2 text-sm text-red-300">
            {loadError}
          </p>
        </div>
      )}
    </div>
  );
}
