import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MAP_HTML } from './mapHtml';
import { dispatchMapEvent, MapProps, useMapSync } from './mapShared';

// Browser build: the same Leaflet page runs in an iframe.
export default function SathaMap(props: MapProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(0);
  const onReady = useCallback(() => setReady((n) => n + 1), []);
  const latest = useRef(props);
  latest.current = props;

  const post = useCallback((json: string) => {
    frame.current?.contentWindow?.postMessage(json, '*');
  }, []);

  useMapSync(props, post, ready);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      try {
        dispatchMapEvent(typeof e.data === 'string' ? JSON.parse(e.data) : e.data, latest.current, onReady);
      } catch {}
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [onReady]);

  return (
    <View style={[StyleSheet.absoluteFill, props.style]}>
      {React.createElement('iframe', {
        ref: frame,
        srcDoc: MAP_HTML,
        title: 'Map',
        onLoad: () => post('{"type":"ping"}'),
        style: { border: 0, width: '100%', height: '100%', display: 'block' },
      })}
    </View>
  );
}
