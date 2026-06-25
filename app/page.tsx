"use client";

import dynamic from "next/dynamic";
import { useCallback, useRef, useState } from "react";
import ColorPicker, { CAR_COLORS, type CarColor } from "@/components/ColorPicker";
import type { VehicleViewerHandle } from "@/components/VehicleViewer";

// Babylon.js touches `window`/`navigator` as soon as its modules are
// evaluated, so the entire VehicleViewer component (including its imports)
// must be excluded from the server render. `ssr: false` here is what makes
// that happen — it's the Next.js equivalent of a client-only dynamic import.
const VehicleViewer = dynamic(() => import("@/components/VehicleViewer"), {
  ssr: false,
});

export default function Home() {
  // VehicleViewer hands this up via onReady once its Babylon scene
  // exists, giving this page an imperative way to drive the 3D engine
  // from plain DOM UI (the color swatches) without either side
  // depending on the other's internals.
  const viewerHandleRef = useRef<VehicleViewerHandle | null>(null);
  const [selectedColorId, setSelectedColorId] = useState(CAR_COLORS[0].id);

  const handleViewerReady = useCallback((handle: VehicleViewerHandle) => {
    viewerHandleRef.current = handle;
  }, []);

  const handleSelectColor = useCallback((color: CarColor) => {
    setSelectedColorId(color.id);
    viewerHandleRef.current?.setBodyColor(color.hex);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-black">
      <VehicleViewer onReady={handleViewerReady} />
      <ColorPicker
        selectedColorId={selectedColorId}
        onSelectColor={handleSelectColor}
      />
    </main>
  );
}
