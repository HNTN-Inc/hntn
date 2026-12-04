"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import "maplibre-gl/dist/maplibre-gl.css";

/** A GeoJSON geometry (Polygon / MultiPolygon) as stored in fsa_boundaries. */
export type Geometry = { type: string; coordinates: unknown };

export interface AreaShape {
  code: string;
  geojson: Geometry;
  fill: string;
  untapped: boolean;
  label: string;
}

/**
 * FSA shapes drawn with MapLibre on a plain background (no paid map tiles). Clicking an area selects it
 * (the URL holds the selection). The tiles under the map are the keyboard and screen-reader way in.
 */
export function AreaMap({ shapes, selected, hrefs, serviceArea }: { shapes: AreaShape[]; selected: string | null; hrefs: Record<string, string>; serviceArea?: Geometry | null }) {
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (!box.current || !shapes.length) return;
    let map: import("maplibre-gl").Map | null = null;
    let cancelled = false;
    (async () => {
      const maplibregl = await import("maplibre-gl");
      if (cancelled || !box.current) return;
      const fc = {
        type: "FeatureCollection",
        features: shapes.map((s) => ({ type: "Feature" as const, geometry: s.geojson, properties: { code: s.code, fill: s.fill, untapped: s.untapped, sel: s.code === selected, label: s.label } })),
      };
      const bounds = new maplibregl.LngLatBounds();
      const walk = (c: unknown): void => {
        if (Array.isArray(c) && typeof c[0] === "number") bounds.extend([c[0] as number, c[1] as number]);
        else if (Array.isArray(c)) c.forEach(walk);
      };
      for (const f of fc.features) walk(f.geometry.coordinates);
      const m = new maplibregl.Map({
        container: box.current,
        style: { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#F5F6F3" } }] },
        bounds, fitBoundsOptions: { padding: 24 }, attributionControl: false, dragRotate: false, pitchWithRotate: false,
      });
      map = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      m.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "Boundaries: Statistics Canada" }));
      m.on("load", () => {
        m.addSource("areas", { type: "geojson", data: fc as never });
        m.addLayer({ id: "fill", type: "fill", source: "areas", paint: { "fill-color": ["get", "fill"], "fill-opacity": ["case", ["get", "untapped"], 0, 0.85] } });
        m.addLayer({ id: "edge", type: "line", source: "areas", paint: { "line-color": "#FFFFFF", "line-width": 1 } });
        m.addLayer({ id: "untapped", type: "line", source: "areas", filter: ["==", ["get", "untapped"], true], paint: { "line-color": "#0B6B58", "line-width": 2, "line-dasharray": [2, 2] } });
        m.addLayer({ id: "sel", type: "line", source: "areas", filter: ["==", ["get", "sel"], true], paint: { "line-color": "#0F1A1C", "line-width": 3 } });
        if (serviceArea) {
          m.addSource("svc", { type: "geojson", data: { type: "Feature", geometry: serviceArea, properties: {} } as never });
          m.addLayer({ id: "svc", type: "line", source: "svc", paint: { "line-color": "#2E3A40", "line-width": 1.5, "line-dasharray": [4, 3] } });
        }
        m.on("click", "fill", (e) => {
          const code = e.features?.[0]?.properties?.code as string | undefined;
          if (code && hrefs[code]) router.push(hrefs[code]!, { scroll: false });
        });
        m.on("mouseenter", "fill", () => { m.getCanvas().style.cursor = "pointer"; });
        m.on("mouseleave", "fill", () => { m.getCanvas().style.cursor = ""; });
      });
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [shapes, selected, hrefs, serviceArea, router]);
  return <div ref={box} role="img" aria-label="Map of your areas, coloured by what to do. The same areas are listed as buttons below." className="h-[360px] w-full overflow-hidden rounded-control border border-sg-line md:h-[440px]" />;
}
