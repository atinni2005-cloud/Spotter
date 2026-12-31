import { useState } from 'react';
import { type GestureResponderEvent, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { colors, radius, space } from '../lib/theme';

/**
 * Small single-series charts for the Progress tab. Tap or drag on a chart
 * (or hover, on the website) to read the exact value of a point.
 */

const PAD = { top: 10, right: 8, bottom: 20, left: 40 };

export type LinePoint = { x: number; y: number; label: string };

type Scale = { min: number; max: number; ticks: number[] };

function niceStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

/** Round axis ends and evenly spaced round ticks. */
function niceScale(values: number[], fromZero = false): Scale {
  let min = fromZero ? 0 : Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const step = niceStep((max - min) / 3);
  min = Math.floor(min / step) * step;
  max = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return { min, max, ticks };
}

const shortDate = (x: number) => new Date(x).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Wraps a chart and turns touch / mouse x into the nearest point index. */
function useScrub(count: number, plotLeft: number, plotWidth: number, xOf: (i: number) => number) {
  const [active, setActive] = useState<number | null>(null);
  const pick = (locationX: number) => {
    if (!count || plotWidth <= 0) return;
    let best = 0;
    for (let i = 1; i < count; i++) {
      if (Math.abs(xOf(i) - locationX) < Math.abs(xOf(best) - locationX)) best = i;
    }
    setActive(best);
  };
  const onEvent = (e: GestureResponderEvent) => pick(e.nativeEvent.locationX);
  const handlers = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderGrant: onEvent,
    onResponderMove: onEvent,
    onResponderRelease: () => setTimeout(() => setActive(null), 2500),
    onPointerMove: (e: { nativeEvent: { offsetX?: number; locationX?: number } }) =>
      pick(e.nativeEvent.offsetX ?? e.nativeEvent.locationX ?? 0),
    onPointerLeave: () => setActive(null),
  };
  return { active, handlers, plotLeft };
}

function Tooltip({ x, width, lines }: { x: number; width: number; lines: string[] }) {
  const w = 132;
  const left = Math.max(0, Math.min(width - w, x - w / 2));
  return (
    <View pointerEvents="none" style={[styles.tooltip, { left, width: w }]}>
      {lines.map((l, i) => (
        <Text key={i} style={i === 0 ? styles.tooltipTitle : styles.tooltipText}>
          {l}
        </Text>
      ))}
    </View>
  );
}

function YAxis({ scale, height, format }: { scale: Scale; height: number; format: (v: number) => string }) {
  const plotH = height - PAD.top - PAD.bottom;
  return (
    <>
      {scale.ticks.map((t) => (
        <Text
          key={t}
          style={[
            styles.axis,
            {
              position: 'absolute',
              left: 0,
              width: PAD.left - 6,
              top: PAD.top + (1 - (t - scale.min) / (scale.max - scale.min)) * plotH - 7,
              textAlign: 'right',
            },
          ]}
        >
          {format(t)}
        </Text>
      ))}
    </>
  );
}

function Grid({ scale, width, height }: { scale: Scale; width: number; height: number }) {
  const plotH = height - PAD.top - PAD.bottom;
  return (
    <>
      {scale.ticks.map((t) => {
        const y = PAD.top + (1 - (t - scale.min) / (scale.max - scale.min)) * plotH;
        return <Line key={t} x1={PAD.left} x2={width - PAD.right} y1={y} y2={y} stroke={colors.border} strokeWidth={1} />;
      })}
    </>
  );
}

export function LineChart({
  points,
  height = 150,
  formatY,
  target,
  targetLabel,
  projection,
  color = colors.accent,
}: {
  points: LinePoint[];
  height?: number;
  formatY: (v: number) => string;
  /** A dashed horizontal reference line, e.g. the goal weight. */
  target?: number | null;
  targetLabel?: string;
  /** A dashed line from the last point to here, e.g. "on pace for the goal by". */
  projection?: LinePoint | null;
  color?: string;
}) {
  const [width, setWidth] = useState(0);
  const all = [...points, ...(projection ? [projection] : [])];
  const xs = all.map((p) => p.x);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const scale = niceScale([...all.map((p) => p.y), ...(target != null ? [target] : [])]);
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const X = (x: number) => PAD.left + (xMax === xMin ? plotW / 2 : ((x - xMin) / (xMax - xMin)) * plotW);
  const Y = (y: number) => PAD.top + (1 - (y - scale.min) / (scale.max - scale.min)) * plotH;
  const { active, handlers } = useScrub(points.length, PAD.left, plotW, (i) => X(points[i].x));

  const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];

  return (
    <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...handlers}>
      {width > 0 && points.length ? (
        <>
          <Svg width={width} height={height} pointerEvents="none">
            <Grid scale={scale} width={width} height={height} />
            {target != null ? (
              <Line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={Y(target)}
                y2={Y(target)}
                stroke={colors.muted}
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            ) : null}
            {projection && last ? (
              <Line
                x1={X(last.x)}
                y1={Y(last.y)}
                x2={X(projection.x)}
                y2={Y(projection.y)}
                stroke={colors.muted}
                strokeWidth={1.5}
                strokeDasharray="2 4"
              />
            ) : null}
            <Path d={path} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
            {points.length <= 30
              ? points.map((p, i) => (
                  <Circle key={i} cx={X(p.x)} cy={Y(p.y)} r={2.5} fill={color} />
                ))
              : null}
            {projection ? (
              <Circle
                cx={X(projection.x)}
                cy={Y(projection.y)}
                r={4}
                fill={colors.card}
                stroke={color}
                strokeWidth={2}
              />
            ) : null}
            {active !== null ? (
              <>
                <Line
                  x1={X(points[active].x)}
                  x2={X(points[active].x)}
                  y1={PAD.top}
                  y2={PAD.top + plotH}
                  stroke={colors.muted}
                  strokeWidth={1}
                />
                <Circle
                  cx={X(points[active].x)}
                  cy={Y(points[active].y)}
                  r={5}
                  fill={color}
                  stroke={colors.card}
                  strokeWidth={2}
                />
              </>
            ) : null}
          </Svg>
          <YAxis scale={scale} height={height} format={formatY} />
          {target != null && targetLabel ? (
            <Text style={[styles.axis, styles.targetLabel, { top: Y(target) - 16 }]}>{targetLabel}</Text>
          ) : null}
          <Text style={[styles.axis, { position: 'absolute', left: PAD.left, bottom: 2 }]}>{shortDate(xMin)}</Text>
          <Text style={[styles.axis, { position: 'absolute', right: PAD.right, bottom: 2 }]}>
            {projection ? `${shortDate(xMax)} (goal)` : shortDate(xMax)}
          </Text>
          {active !== null ? (
            <Tooltip x={X(points[active].x)} width={width} lines={[points[active].label, formatY(points[active].y)]} />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

export type Bar = { label: string; value: number | null; color?: string; detail?: string };

export function BarChart({
  bars,
  height = 130,
  formatY,
  target,
  targetLabel,
  max,
}: {
  bars: Bar[];
  height?: number;
  formatY: (v: number) => string;
  target?: number | null;
  targetLabel?: string;
  max?: number;
}) {
  const [width, setWidth] = useState(0);
  const values = bars.map((b) => b.value ?? 0);
  const scale = max ? { min: 0, max, ticks: [0, max / 2, max] } : niceScale([1, ...values, target ?? 0], true);
  const top = scale.max;
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const slot = bars.length ? plotW / bars.length : 0;
  const barW = Math.max(2, slot - 2); // 2px gap between bars
  const X = (i: number) => PAD.left + i * slot + slot / 2;
  const Y = (v: number) => PAD.top + (1 - v / top) * plotH;
  const { active, handlers } = useScrub(bars.length, PAD.left, plotW, X);

  return (
    <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...handlers}>
      {width > 0 ? (
        <>
          <Svg width={width} height={height} pointerEvents="none">
            <Grid scale={scale} width={width} height={height} />
            {bars.map((b, i) => {
              if (b.value == null) {
                return (
                  <Rect
                    key={i}
                    x={X(i) - barW / 2}
                    y={PAD.top + plotH - 2}
                    width={barW}
                    height={2}
                    fill={colors.border}
                  />
                );
              }
              const h = Math.max(2, plotH - (Y(b.value) - PAD.top));
              const r = Math.min(4, barW / 2, h / 2);
              const x0 = X(i) - barW / 2;
              const y0 = PAD.top + plotH - h;
              // Rounded top, square base anchored to the baseline.
              const d = `M${x0},${PAD.top + plotH} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + barW - r} Q${x0 + barW},${y0} ${x0 + barW},${y0 + r} V${PAD.top + plotH} Z`;
              return (
                <Path
                  key={i}
                  d={d}
                  fill={b.color ?? colors.accent}
                  opacity={active === null || active === i ? 1 : 0.45}
                />
              );
            })}
            {target != null ? (
              <Line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={Y(target)}
                y2={Y(target)}
                stroke={colors.text}
                strokeOpacity={0.7}
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            ) : null}
          </Svg>
          <YAxis scale={scale} height={height} format={formatY} />
          {target != null && targetLabel ? (
            <Text style={[styles.axis, styles.targetLabel, { top: Y(target) - 16 }]}>{targetLabel}</Text>
          ) : null}
          {bars.length ? (
            <>
              <Text style={[styles.axis, { position: 'absolute', left: PAD.left, bottom: 2 }]}>{bars[0].label}</Text>
              <Text style={[styles.axis, { position: 'absolute', right: PAD.right, bottom: 2 }]}>
                {bars[bars.length - 1].label}
              </Text>
            </>
          ) : null}
          {active !== null ? (
            <Tooltip
              x={X(active)}
              width={width}
              lines={[
                bars[active].label,
                bars[active].value == null ? 'Nothing logged' : formatY(bars[active].value!),
                ...(bars[active].detail ? [bars[active].detail!] : []),
              ]}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/** Tiny line with no axes, for lists. */
export function Sparkline({
  values,
  width = 90,
  height = 32,
  color = colors.accent,
}: {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
}) {
  if (values.length < 2) return null;
  const { min, max } = niceScale(values);
  const X = (i: number) => 3 + (i / (values.length - 1)) * (width - 6);
  const Y = (v: number) => 3 + (1 - (v - min) / (max - min)) * (height - 6);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  return (
    <Svg width={width} height={height}>
      <Path d={d} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={X(values.length - 1)} cy={Y(values[values.length - 1])} r={3} fill={color} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  axis: { color: colors.muted, fontSize: 11, fontVariant: ['tabular-nums'] },
  targetLabel: { position: 'absolute', left: PAD.left + 4, color: colors.text },
  tooltip: {
    position: 'absolute',
    top: 0,
    backgroundColor: colors.cardAlt,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingVertical: space.xs,
    paddingHorizontal: space.sm,
  },
  tooltipTitle: { color: colors.muted, fontSize: 11 },
  tooltipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
});
