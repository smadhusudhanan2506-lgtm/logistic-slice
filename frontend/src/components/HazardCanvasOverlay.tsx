import React, { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import * as turf from '@turf/turf';
import { buildFloodGeometry } from '../utils/hazardGeometry';

interface HazardCanvasOverlayProps {
  scenarios: any[];
  visible: boolean;
  animProgress: number;
}

export const HazardCanvasOverlay: React.FC<HazardCanvasOverlayProps> = ({
  scenarios,
  visible,
  animProgress,
}) => {
  const map = useMap();
  const scenariosRef = useRef(scenarios);
  const visibleRef = useRef(visible);
  const animProgressRef = useRef(animProgress);

  scenariosRef.current = scenarios;
  visibleRef.current = visible;
  animProgressRef.current = animProgress;

  useEffect(() => {
    const overlayPane = map.getPanes().overlayPane;
    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '405';
    overlayPane.appendChild(canvas);

    let rafId = 0;

    const drawFrame = (nowMs: number) => {
      const size = map.getSize();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(size.x * dpr);
      const targetH = Math.round(size.y * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const topLeftLayerPt = map.containerPointToLayerPoint([0, 0]);
      canvas.style.transform = `translate3d(${topLeftLayerPt.x}px, ${topLeftLayerPt.y}px, 0)`;
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);

      if (!visibleRef.current || !scenariosRef.current?.length) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }

      const tSec = nowMs * 0.001;
      const animP = Math.max(0.2, Math.min(1, animProgressRef.current));

      const traceOrganic = (pts: { x: number; y: number }[]) => {
        if (pts.length < 3) return;
        ctx.beginPath();
        const firstMidX = (pts[pts.length - 1].x + pts[0].x) * 0.5;
        const firstMidY = (pts[pts.length - 1].y + pts[0].y) * 0.5;
        ctx.moveTo(firstMidX, firstMidY);
        for (let i = 0; i < pts.length; i++) {
          const next = pts[(i + 1) % pts.length];
          const midX = (pts[i].x + next.x) * 0.5;
          const midY = (pts[i].y + next.y) * 0.5;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        ctx.closePath();
      };

      for (const sc of scenariosRef.current) {
        if (!sc?.polygon_geojson?.coordinates?.[0]) continue;
        const basePoly = turf.polygon(sc.polygon_geojson.coordinates);
        const ctr = turf.centroid(basePoly).geometry.coordinates;
        const areaKm2 = Math.max(1.2, turf.area(basePoly) / 1_000_000);
        const radiusKm = Math.max(8, Math.sqrt(areaKm2 / Math.PI));

        const dtype = sc.disaster_type;
        const isFlood = dtype === 'Flood';
        const isRain = dtype === 'Heavy Rainfall';
        const isLandslide = dtype === 'Landslide';
        const isQuake = dtype === 'Earthquake';
        const isCyclone = dtype === 'Cyclone';
        const isSnow = dtype === 'Snowfall or Severe Weather';
        const isBridge = dtype === 'Road or Bridge Failure';
        const isRiot = dtype === 'Riot / Civil Unrest' || (!isFlood && !isRain && !isLandslide && !isQuake && !isCyclone && !isSnow && !isBridge);

        const centerPt = map.latLngToContainerPoint([ctr[1], ctr[0]]);
        const dLngDeg = radiusKm / (111.0 * Math.max(0.4, Math.cos((ctr[1] * Math.PI) / 180)));
        const edgePt = map.latLngToContainerPoint([ctr[1], ctr[0] + dLngDeg]);
        const pxRadius = Math.max(46, Math.abs(edgePt.x - centerPt.x));

        // ============================================================
        // 1. EARTHQUAKE: Soft Translucent Radial Glow + 8 Glowing Rings
        // ============================================================
        if (isQuake) {
          const R = pxRadius * 1.55 * (0.45 + 0.55 * animP);

          ctx.save();
          const grad = ctx.createRadialGradient(centerPt.x, centerPt.y, 0, centerPt.x, centerPt.y, R);
          grad.addColorStop(0.0, 'rgba(239, 44, 44, 0.56)');
          grad.addColorStop(0.24, 'rgba(239, 68, 68, 0.44)');
          grad.addColorStop(0.45, 'rgba(249, 115, 22, 0.34)');
          grad.addColorStop(0.66, 'rgba(234, 179, 8, 0.24)');
          grad.addColorStop(0.84, 'rgba(34, 197, 94, 0.14)');
          grad.addColorStop(1.0, 'rgba(34, 197, 94, 0)');

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(centerPt.x, centerPt.y, R, 0, Math.PI * 2);
          ctx.fill();

          const pulseShift = (tSec * 0.16) % 0.1;
          const rings = [0.13, 0.22, 0.32, 0.43, 0.55, 0.68, 0.81, 0.94];
          rings.forEach((frac, idx) => {
            const r = R * (frac + pulseShift * 0.45);
            ctx.beginPath();
            ctx.arc(centerPt.x, centerPt.y, r, 0, Math.PI * 2);
            ctx.shadowBlur = idx < 3 ? 12 : 6;
            ctx.shadowColor = idx < 2 ? 'rgba(255, 255, 255, 0.88)' : 'rgba(251, 191, 36, 0.72)';
            ctx.strokeStyle =
              idx < 2
                ? 'rgba(255, 255, 255, 0.9)'
                : idx < 5
                ? 'rgba(254, 240, 138, 0.7)'
                : 'rgba(253, 224, 71, 0.4)';
            ctx.lineWidth = idx < 2 ? 2.0 : 1.25;
            ctx.stroke();
          });
          ctx.restore();
        }

        // ============================================================
        // 2. FLOOD: Realistic Soft-Feathered Satellite Inundation Water Shader
        // ============================================================
        if (isFlood) {
          const fl = buildFloodGeometry(ctr[1], ctr[0], radiusKm * 1.28, animP);
          const toPts = (arr: [number, number][]) => arr.map((ll) => map.latLngToContainerPoint(ll));
          const spinePts = toPts(fl.spineLatLng);

          ctx.save();

          const prevFilter = ctx.filter;
          ctx.filter = 'blur(10px)';

          const basinLobes = spinePts.map((pt, i) => {
            const prog = i / Math.max(1, spinePts.length - 1);
            const swell = 0.78 + 0.48 * Math.sin(prog * Math.PI);
            const rOuter = Math.max(40, pxRadius * 0.72 * swell * animP);
            return { x: pt.x, y: pt.y, r: rOuter };
          });

          if (spinePts.length >= 5) {
            const p1 = spinePts[1];
            const p2 = spinePts[3];
            const p3 = spinePts[4];
            basinLobes.push(
              { x: p1.x - pxRadius * 0.32, y: p1.y + pxRadius * 0.28, r: Math.max(30, pxRadius * 0.48 * animP) },
              { x: p2.x + pxRadius * 0.34, y: p2.y - pxRadius * 0.28, r: Math.max(32, pxRadius * 0.52 * animP) },
              { x: p3.x - pxRadius * 0.26, y: p3.y + pxRadius * 0.32, r: Math.max(28, pxRadius * 0.44 * animP) }
            );
          }

          basinLobes.forEach((lb) => {
            const wg = ctx.createRadialGradient(lb.x, lb.y, 0, lb.x, lb.y, lb.r);
            wg.addColorStop(0.0, 'rgba(2, 132, 199, 0.48)');
            wg.addColorStop(0.35, 'rgba(14, 165, 233, 0.36)');
            wg.addColorStop(0.68, 'rgba(56, 189, 248, 0.22)');
            wg.addColorStop(1.0, 'rgba(56, 189, 248, 0)');
            ctx.fillStyle = wg;
            ctx.beginPath();
            ctx.arc(lb.x, lb.y, lb.r, 0, Math.PI * 2);
            ctx.fill();
          });

          const modPts = toPts(fl.moderateFloodPoly);
          if (modPts.length >= 3) {
            traceOrganic(modPts);
            ctx.fillStyle = 'rgba(14, 116, 144, 0.34)';
            ctx.fill();
          }

          const highPts = toPts(fl.highFloodPoly);
          if (highPts.length >= 3) {
            traceOrganic(highPts);
            ctx.fillStyle = 'rgba(3, 105, 161, 0.44)';
            ctx.fill();
          }

          ctx.filter = prevFilter;

          if (spinePts.length >= 3) {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            const drawSpinePath = () => {
              ctx.beginPath();
              ctx.moveTo(spinePts[0].x, spinePts[0].y);
              for (let i = 1; i < spinePts.length - 1; i++) {
                const xc = (spinePts[i].x + spinePts[i + 1].x) * 0.5;
                const yc = (spinePts[i].y + spinePts[i + 1].y) * 0.5;
                ctx.quadraticCurveTo(spinePts[i].x, spinePts[i].y, xc, yc);
              }
              ctx.lineTo(spinePts[spinePts.length - 1].x, spinePts[spinePts.length - 1].y);
            };
            drawSpinePath();
            ctx.shadowBlur = 18;
            ctx.shadowColor = 'rgba(14, 165, 233, 0.65)';
            ctx.strokeStyle = 'rgba(12, 74, 110, 0.62)';
            ctx.lineWidth = Math.max(10, pxRadius * 0.11);
            ctx.stroke();

            drawSpinePath();
            ctx.shadowBlur = 6;
            ctx.shadowColor = 'rgba(186, 230, 253, 0.55)';
            ctx.strokeStyle = 'rgba(125, 211, 252, 0.46)';
            ctx.lineWidth = Math.max(2.6, pxRadius * 0.028);
            ctx.setLineDash([18, 22]);
            ctx.lineDashOffset = -tSec * 14;
            ctx.stroke();
            ctx.setLineDash([]);
          }

          ctx.restore();
        }

        // ============================================================
        // 3. HEAVY RAINFALL: Monsoon Cloudburst Plumes + Animated Rain Streaks
        // ============================================================
        if (isRain) {
          const R = pxRadius * 1.45 * (0.45 + 0.55 * animP);
          ctx.save();
          const lobes = [
            { dx: 0, dy: 0, r: R * 0.95, a: 0.42 },
            { dx: -R * 0.35, dy: -R * 0.18, r: R * 0.65, a: 0.34 },
            { dx: R * 0.32, dy: R * 0.22, r: R * 0.68, a: 0.34 },
          ];
          lobes.forEach((lb) => {
            const g = ctx.createRadialGradient(centerPt.x + lb.dx, centerPt.y + lb.dy, 0, centerPt.x + lb.dx, centerPt.y + lb.dy, lb.r);
            g.addColorStop(0, `rgba(14, 165, 233, ${lb.a})`);
            g.addColorStop(0.55, `rgba(56, 189, 248, ${lb.a * 0.58})`);
            g.addColorStop(1, 'rgba(56, 189, 248, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(centerPt.x + lb.dx, centerPt.y + lb.dy, lb.r, 0, Math.PI * 2);
            ctx.fill();
          });
          // Animated falling monsoon streaks
          ctx.strokeStyle = 'rgba(186, 230, 253, 0.48)';
          ctx.lineWidth = 1.4;
          for (let i = 0; i < 24; i++) {
            const ang = (i * 2.399) % (Math.PI * 2);
            const dist = ((i * 37) % 100) / 100 * R * 0.78;
            const fall = ((tSec * 90 + i * 23) % 40) - 20;
            const rx = centerPt.x + Math.cos(ang) * dist - fall * 0.35;
            const ry = centerPt.y + Math.sin(ang) * dist + fall;
            ctx.beginPath();
            ctx.moveTo(rx, ry);
            ctx.lineTo(rx - 5, ry + 14);
            ctx.stroke();
          }
          ctx.restore();
        }

        // ============================================================
        // 4. LANDSLIDE: Multi-Lobe Organic Slope-Failure Thermal Heatmap
        // ============================================================
        if (isLandslide) {
          const R = pxRadius * 1.48 * (0.45 + 0.55 * animP);
          const lobes = [
            { dx: 0, dy: 0, r: R * 1.0, coreAlpha: 0.74 },
            { dx: -R * 0.34, dy: -R * 0.22, r: R * 0.68, coreAlpha: 0.45 },
            { dx: R * 0.36, dy: R * 0.28, r: R * 0.72, coreAlpha: 0.48 },
            { dx: -R * 0.18, dy: R * 0.32, r: R * 0.56, coreAlpha: 0.38 },
            { dx: R * 0.28, dy: -R * 0.16, r: R * 0.58, coreAlpha: 0.36 },
          ];

          ctx.save();
          lobes.forEach((lb) => {
            const lx = centerPt.x + lb.dx;
            const ly = centerPt.y + lb.dy;
            const hg = ctx.createRadialGradient(lx, ly, 0, lx, ly, lb.r);
            hg.addColorStop(0.0, `rgba(239, 35, 35, ${lb.coreAlpha})`);
            hg.addColorStop(0.24, `rgba(239, 68, 68, ${lb.coreAlpha * 0.85})`);
            hg.addColorStop(0.46, `rgba(249, 115, 22, ${lb.coreAlpha * 0.70})`);
            hg.addColorStop(0.68, `rgba(234, 179, 8, ${lb.coreAlpha * 0.48})`);
            hg.addColorStop(0.86, `rgba(74, 222, 128, ${lb.coreAlpha * 0.24})`);
            hg.addColorStop(1.0, 'rgba(34, 197, 94, 0)');
            ctx.fillStyle = hg;
            ctx.beginPath();
            ctx.arc(lx, ly, lb.r, 0, Math.PI * 2);
            ctx.fill();
          });

          const pulseR = R * (0.18 + ((tSec * 0.25) % 0.16));
          ctx.beginPath();
          ctx.arc(centerPt.x, centerPt.y, pulseR, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(254, 202, 202, 0.55)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.restore();
        }

        // ============================================================
        // 5. CYCLONE: Rotating Atmospheric Storm Vortex & Rain Bands
        // ============================================================
        if (isCyclone) {
          const R = pxRadius * 1.55 * (0.45 + 0.55 * animP);
          ctx.save();
          const cg = ctx.createRadialGradient(centerPt.x, centerPt.y, R * 0.08, centerPt.x, centerPt.y, R);
          cg.addColorStop(0.0, 'rgba(15, 23, 42, 0.15)');
          cg.addColorStop(0.25, 'rgba(139, 92, 246, 0.44)');
          cg.addColorStop(0.55, 'rgba(56, 189, 248, 0.30)');
          cg.addColorStop(1.0, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.arc(centerPt.x, centerPt.y, R, 0, Math.PI * 2);
          ctx.fill();

          for (let arm = 0; arm < 4; arm++) {
            const baseRot = tSec * 0.65 + (arm * Math.PI) / 2;
            ctx.beginPath();
            for (let step = 0; step <= 26; step++) {
              const f = step / 26;
              const ang = baseRot + f * 2.9;
              const rad = R * (0.12 + f * 0.78);
              const px = centerPt.x + Math.cos(ang) * rad;
              const py = centerPt.y + Math.sin(ang) * rad;
              if (step === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.strokeStyle = 'rgba(196, 181, 253, 0.62)';
            ctx.lineWidth = 2.4;
            ctx.stroke();
          }
          ctx.restore();
        }

        // ============================================================
        // 6. SNOWFALL / SEVERE WEATHER: Soft Alpine Frost & Ice Blanket
        // ============================================================
        if (isSnow) {
          const R = pxRadius * 1.42 * (0.45 + 0.55 * animP);
          ctx.save();
          const sg = ctx.createRadialGradient(centerPt.x, centerPt.y, 0, centerPt.x, centerPt.y, R);
          sg.addColorStop(0.0, 'rgba(224, 242, 254, 0.52)');
          sg.addColorStop(0.45, 'rgba(147, 197, 253, 0.34)');
          sg.addColorStop(0.8, 'rgba(56, 189, 248, 0.14)');
          sg.addColorStop(1.0, 'rgba(147, 197, 253, 0)');
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.arc(centerPt.x, centerPt.y, R, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          for (let i = 0; i < 22; i++) {
            const ang = (i * 1.9 + tSec * 0.18) % (Math.PI * 2);
            const r = R * (0.15 + ((i * 29) % 70) / 100);
            ctx.beginPath();
            ctx.arc(centerPt.x + Math.cos(ang) * r, centerPt.y + Math.sin(ang) * r, 2.0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // ============================================================
        // 7. ROAD/BRIDGE FAILURE OR RIOT / CIVIL UNREST: Realistic Amber-Crimson Cordon & Fracture Zone
        // ============================================================
        if (isBridge || isRiot) {
          const R = pxRadius * 1.38 * (0.45 + 0.55 * animP);
          ctx.save();
          const lobes = isRiot
            ? [
                { dx: 0, dy: 0, r: R * 0.95, a: 0.52 },
                { dx: -R * 0.30, dy: R * 0.16, r: R * 0.62, a: 0.36 },
                { dx: R * 0.28, dy: -R * 0.18, r: R * 0.58, a: 0.36 },
              ]
            : [{ dx: 0, dy: 0, r: R * 0.9, a: 0.56 }];
          lobes.forEach((lb) => {
            const g = ctx.createRadialGradient(centerPt.x + lb.dx, centerPt.y + lb.dy, 0, centerPt.x + lb.dx, centerPt.y + lb.dy, lb.r);
            g.addColorStop(0.0, `rgba(220, 38, 38, ${lb.a})`);
            g.addColorStop(0.32, `rgba(245, 158, 11, ${lb.a * 0.82})`);
            g.addColorStop(0.68, `rgba(251, 191, 36, ${lb.a * 0.38})`);
            g.addColorStop(1.0, 'rgba(245, 158, 11, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(centerPt.x + lb.dx, centerPt.y + lb.dy, lb.r, 0, Math.PI * 2);
            ctx.fill();
          });

          // Pulsing perimeter cordon ring (clean, transparent, unobtrusive)
          const pulseA = 0.25 + ((tSec * 0.22) % 0.55);
          [0.32, 0.56, pulseA].forEach((frac) => {
            ctx.beginPath();
            ctx.arc(centerPt.x, centerPt.y, R * frac, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(253, 186, 116, 0.65)';
            ctx.lineWidth = 1.6;
            ctx.setLineDash(isRiot ? [7, 5] : []);
            ctx.stroke();
          });
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.remove();
    };
  }, [map]);

  return null;
};
