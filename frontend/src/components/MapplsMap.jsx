import { useEffect, useRef, useState } from 'react';
import { fetchMapplsBrowserKey } from '../api.js';

const MAX_ROUTE_LAYERS = 6;
let sdkPromise = null;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
}

export function preloadMapplsSdk() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.mappls?.Map) return Promise.resolve(window.mappls);
  if (sdkPromise) return sdkPromise;

  sdkPromise = fetchMapplsBrowserKey()
    .then((key) => new Promise((resolve, reject) => {
      const encodedKey = encodeURIComponent(key);
      const urls = [
        `https://sdk.mappls.com/map/sdk/web?v=3.0&access_token=${encodedKey}`,
        `https://apis.mappls.com/advancedmaps/api/${encodedKey}/map_sdk?v=3.0&layer=vector`,
      ];

      const loadFrom = (index) => {
        if (index >= urls.length) {
          reject(new Error('Failed to load Mappls Web Maps JS SDK. Check that the key is active and allows this domain.'));
          return;
        }

        const script = document.createElement('script');
        let settled = false;
        script.src = urls[index];
        script.async = true;
        script.onload = () => {
          if (settled) return;
          settled = true;
          if (window.mappls?.Map) {
            resolve(window.mappls);
          } else {
            script.remove();
            loadFrom(index + 1);
          }
        };
        script.onerror = () => {
          if (settled) return;
          settled = true;
          script.remove();
          loadFrom(index + 1);
        };
        document.head.appendChild(script);
      };

      loadFrom(0);
    }))
    .catch((err) => {
      sdkPromise = null;
      throw err;
    });
  return sdkPromise;
}

function clearRouteLayers(map) {
  try {
    for (let i = 0; i < MAX_ROUTE_LAYERS; i++) {
      for (const suffix of ['casing', 'line']) {
        const layerId = `dw-route-${suffix}-${i}`;
        if (map.getLayer?.(layerId)) map.removeLayer(layerId);
      }
      const sourceId = `dw-route-src-${i}`;
      if (map.getSource?.(sourceId)) map.removeSource(sourceId);
    }
  } catch {
    // Ignore teardown errors
  }
}

function fitAllRoutes(map, routes) {
  if (typeof map.fitBounds !== 'function') return;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  for (const r of routes) {
    const coords = r?.geometry?.coordinates;
    if (!Array.isArray(coords)) continue;
    for (const [lon, lat] of coords) {
      if (lon < minLon) minLon = lon;
      if (lat < minLat) minLat = lat;
      if (lon > maxLon) maxLon = lon;
      if (lat > maxLat) maxLat = lat;
    }
  }

  if (Number.isFinite(minLon)) {
    const isNarrow = window.innerWidth <= 768;
    map.fitBounds(
      [
        [minLon, minLat],
        [maxLon, maxLat],
      ],
      {
        padding: isNarrow
          ? { top: 280, right: 24, bottom: 24, left: 24 }
          : {
              top: 44,
              right: 44,
              bottom: 44,
              left: routes.length > 0 && window.innerWidth >= 1040 ? 768 : 428,
            },
        duration: 250,
      },
    );
  }
}

function buildRouteGeoJson(route, isSelected) {
  if (isSelected && Array.isArray(route.sectors) && route.sectors.length > 0) {
    return {
      type: 'FeatureCollection',
      features: route.sectors.map((sec) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: sec.coordinates },
        properties: {
          color: sec.band?.color || '#15803d',
          checkpointIndex: sec.checkpointIndex,
        },
      })),
    };
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: route.geometry,
        properties: { color: '#94a3b8' },
      },
    ],
  };
}

export default function MapplsMap({
  isVisible,
  routes,
  selectedRouteIndex,
  onSelectRoute,
  showCheckpoints,
  selectedCheckpointIndex,
  onSelectCheckpoint,
  reports = [],
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const listenersRef = useRef([]);
  const lastRoutesRef = useRef(null);
  const initStartedRef = useRef(false);
  const [sdkError, setSdkError] = useState('');
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;
    let cancelled = false;
    let readyTimer = null;

    preloadMapplsSdk()
      .then((mappls) => {
        if (cancelled || !containerRef.current || !mappls) return;
        const markReady = () => {
          if (!cancelled) setMapReady(true);
        };

        // Disable 3D compass/pitch control and 3D tilting
        const mapInstance = new mappls.Map(containerRef.current.id, {
          center: { lat: 28.6139, lng: 77.209 },
          zoom: 6,
          rotateControl: false,
          pitch: 0,
          maxPitch: 0,
          pitchWithRotate: false,
          touchPitch: false,
        });
        mapRef.current = mapInstance;

        if (mapInstance.loaded?.()) {
          markReady();
        } else {
          mapInstance.on?.('load', markReady);
          mapInstance.addListener?.('load', markReady);
          readyTimer = setTimeout(markReady, 450);
        }
      })
      .catch((err) => {
        if (!cancelled) setSdkError(err.message);
      });

    return () => {
      cancelled = true;
      if (readyTimer) clearTimeout(readyTimer);
      markersRef.current.forEach((m) => m?.remove?.());
      markersRef.current = [];
      if (mapRef.current) {
        clearRouteLayers(mapRef.current);
        mapRef.current.remove?.();
        mapRef.current = null;
      }
      initStartedRef.current = false;
    };
  }, []);

  // Resize WebGL canvas cleanly when switching back from kept-alive landing page
  useEffect(() => {
    if (!isVisible || !mapRef.current) return;
    const id = requestAnimationFrame(() => {
      mapRef.current?.resize?.();
      if (Array.isArray(routes) && routes.length > 0) {
        fitAllRoutes(mapRef.current, routes);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [isVisible, routes]);

  useEffect(() => {
    const map = mapRef.current;
    const mappls = window.mappls;
    if (!mapReady || !map || !mappls) return;

    listenersRef.current.forEach(({ event, layerId, fn }) => map.off?.(event, layerId, fn));
    listenersRef.current = [];
    markersRef.current.forEach((m) => m?.remove?.());
    markersRef.current = [];
    clearRouteLayers(map);

    if (Array.isArray(routes) && routes.length > 0) {
      // Draw unselected alternatives underneath, then selected multi-sector route on top
      const ordered = [
        ...routes.filter((r) => r.index !== selectedRouteIndex),
        ...routes.filter((r) => r.index === selectedRouteIndex),
      ];

      if (map.addSource && map.addLayer) {
        ordered.forEach((r) => {
          const coords = r?.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) return;

          const isSelected = r.index === selectedRouteIndex;
          const sourceId = `dw-route-src-${r.index}`;
          const casingId = `dw-route-casing-${r.index}`;
          const lineId = `dw-route-line-${r.index}`;

          map.addSource(sourceId, {
            type: 'geojson',
            data: buildRouteGeoJson(r, isSelected),
          });

          map.addLayer({
            id: casingId,
            type: 'line',
            source: sourceId,
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': isSelected ? '#ffffff' : '#e2e8f0',
              'line-width': isSelected ? 9 : 6,
              'line-opacity': isSelected ? 0.92 : 0.7,
            },
          });

          map.addLayer({
            id: lineId,
            type: 'line',
            source: sourceId,
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': isSelected ? ['get', 'color'] : '#94a3b8',
              'line-width': isSelected ? 5.5 : 4,
              'line-opacity': isSelected ? 0.96 : 0.78,
            },
          });

          const onClick = (e) => {
            if (isSelected) {
              const cpIdx = e?.features?.[0]?.properties?.checkpointIndex;
              if (typeof cpIdx === 'number') onSelectCheckpoint(cpIdx);
            } else {
              onSelectRoute(r.index);
            }
          };
          const onEnter = () => {
            if (map.getCanvas?.()) map.getCanvas().style.cursor = 'pointer';
          };
          const onLeave = () => {
            if (map.getCanvas?.()) map.getCanvas().style.cursor = '';
          };

          map.on?.('click', lineId, onClick);
          map.on?.('mouseenter', lineId, onEnter);
          map.on?.('mouseleave', lineId, onLeave);
          listenersRef.current.push(
            { event: 'click', layerId: lineId, fn: onClick },
            { event: 'mouseenter', layerId: lineId, fn: onEnter },
            { event: 'mouseleave', layerId: lineId, fn: onLeave },
          );
        });
      }

      if (lastRoutesRef.current !== routes) {
        lastRoutesRef.current = routes;
        fitAllRoutes(map, routes);
      }

      const activeRoute = routes.find((r) => r.index === selectedRouteIndex) ?? routes[0];
      const cps = activeRoute?.checkpoints ?? [];
      if (mappls.Marker && cps.length > 0) {
        const visiblePoints = showCheckpoints ? cps : [cps[0], cps[cps.length - 1]].filter(Boolean);
        visiblePoints.forEach((cp, idx) => {
          const label = showCheckpoints
            ? `CP ${cp.index + 1} · ${cp.distanceKm} km`
            : idx === 0
              ? activeRoute.originLabel
              : activeRoute.destinationLabel;
          const marker = new mappls.Marker({
            map,
            position: { lat: cp.lat, lng: cp.lon },
            popupHtml: `<div><strong>${escapeHtml(label)}</strong><br/>${escapeHtml(cp.band?.label)}</div>`,
          });
          if (showCheckpoints) {
            marker.addListener?.('click', () => onSelectCheckpoint(cp.index));
          }
          markersRef.current.push(marker);
        });
      }
    }

    if (mappls.Marker && Array.isArray(reports) && reports.length > 0) {
      reports.forEach((rep) => {
        if (!Number.isFinite(rep?.lat) || !Number.isFinite(rep?.lon)) return;
        const marker = new mappls.Marker({
          map,
          position: { lat: rep.lat, lng: rep.lon },
          popupHtml: `<div><strong>Driver report (unverified)</strong><br/>${escapeHtml(rep.band?.label || rep.severity)} · ${escapeHtml(rep.note || 'Roadside observation')}</div>`,
        });
        markersRef.current.push(marker);
      });
    }
  }, [
    mapReady,
    routes,
    selectedRouteIndex,
    showCheckpoints,
    selectedCheckpointIndex,
    onSelectRoute,
    onSelectCheckpoint,
    reports,
  ]);

  return (
    <div className="map-wrapper">
      {sdkError && <div className="map-error">{sdkError}</div>}
      <div id="mappls-canvas" ref={containerRef} className="map-canvas" />
    </div>
  );
}
