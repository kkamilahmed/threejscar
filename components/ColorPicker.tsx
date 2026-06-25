"use client";

// Hex values double as both the swatch's visual fill and the value
// handed to VehicleViewer's `setBodyColor` — no Babylon types needed
// in this file, keeping the UI layer independent of the 3D engine.
export interface CarColor {
  id: string;
  name: string;
  hex: string;
}

export const CAR_COLORS: CarColor[] = [
  { id: "pearl-white", name: "Pearl White", hex: "#F0F0EB" },
  { id: "midnight-black", name: "Midnight Black", hex: "#0B0B0D" },
  { id: "racing-red", name: "Racing Red", hex: "#C8102E" },
  { id: "ocean-blue", name: "Ocean Blue", hex: "#1B4F91" },
  { id: "forest-green", name: "Forest Green", hex: "#1B4332" },
  { id: "burnt-orange", name: "Burnt Orange", hex: "#C1440E" },
  { id: "gunmetal-grey", name: "Gunmetal Grey", hex: "#2A3439" },
  { id: "gold", name: "Gold", hex: "#D4AF37" },
];

interface ColorPickerProps {
  selectedColorId: string;
  onSelectColor: (color: CarColor) => void;
}

export default function ColorPicker({
  selectedColorId,
  onSelectColor,
}: ColorPickerProps) {
  const selectedColor = CAR_COLORS.find((color) => color.id === selectedColorId);

  return (
    <div className="absolute bottom-6 left-6 w-60 rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.08] to-black/70 p-4 shadow-2xl backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/50">
          Paint
        </p>
        <p className="text-xs font-medium text-white/80">{selectedColor?.name}</p>
      </div>
      <div className="grid grid-cols-4 gap-3">
        {CAR_COLORS.map((color) => {
          const isSelected = color.id === selectedColorId;
          return (
            <button
              key={color.id}
              type="button"
              title={color.name}
              aria-label={color.name}
              aria-pressed={isSelected}
              onClick={() => onSelectColor(color)}
              className={`h-10 w-10 rounded-full border border-white/20 transition-all duration-150 hover:scale-110 ${
                isSelected
                  ? "scale-105 ring-2 ring-white ring-offset-2 ring-offset-black/80"
                  : ""
              }`}
              style={{
                backgroundColor: color.hex,
                boxShadow:
                  "inset 0 1px 2px rgba(255,255,255,0.4), inset 0 -3px 5px rgba(0,0,0,0.35)",
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
