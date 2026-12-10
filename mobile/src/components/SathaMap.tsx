import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { MAP_HTML } from './mapHtml';
import { dispatchMapEvent, MapProps, useMapSync } from './mapShared';

// The library declares its props generic as 'undefined', which collapses to 'never' under strict TS.
type WebHandle = { injectJavaScript: (script: string) => void; reload: () => void };
const NativeWebView = WebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebHandle> }>;

// Phone build: the Leaflet page runs in a WebView.
export default function SathaMap(props: MapProps) {
  const web = useRef<WebHandle>(null);
  const [ready, setReady] = useState(0);
  const onReady = useCallback(() => setReady((n) => n + 1), []);
  const latest = useRef(props);
  latest.current = props;

  const post = useCallback((json: string) => {
    web.current?.injectJavaScript(`window.__mapCmd&&window.__mapCmd(${json});true;`);
  }, []);

  useMapSync(props, post, ready);

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    try {
      dispatchMapEvent(JSON.parse(e.nativeEvent.data), latest.current, onReady);
    } catch {}
  }, [onReady]);

  return (
    <View style={[StyleSheet.absoluteFill, props.style]}>
      <NativeWebView
        ref={web}
        originWhitelist={['*']}
        // baseUrl gives the page an origin, so map-tile requests carry the Referer OpenStreetMap requires.
        source={{ html: MAP_HTML, baseUrl: 'https://localhost/' }}
        applicationNameForUserAgent="SathaApp/1.0"
        onMessage={onMessage}
        onLoadEnd={() => post('{"type":"ping"}')}
        // The system may kill the page of a WebView to free memory: load it again instead of staying blank.
        onRenderProcessGone={() => web.current?.reload()}
        onContentProcessDidTerminate={() => web.current?.reload()}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        setSupportMultipleWindows={false}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        style={styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  web: { flex: 1, backgroundColor: '#E6EAED' },
});
