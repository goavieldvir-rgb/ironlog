import React from 'react'
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip } from 'recharts'
import { ACCENT_FILL, CHALK, CHALKDIM, MUTED, SURFACE } from '../theme.js'

// The "compare with earlier sessions" line chart, split out of SessionDetail
// so the chart library stays out of the main download.
export default function CompareChart({ points, lang, unit, label, fmtNum }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={points} margin={{ top: 8, right: 12, left: 12, bottom: 0 }}>
        <XAxis dataKey="label" stroke={CHALKDIM} fontSize={10} tickLine={false} axisLine={false} minTickGap={16} reversed={lang === 'he'} />
        <YAxis hide domain={['dataMin', 'dataMax']} />
        <Tooltip
          contentStyle={{ background: SURFACE, border: 0, borderRadius: 12, fontSize: 13 }}
          labelStyle={{ color: CHALK }}
          formatter={(v) => [`${fmtNum(v)} ${unit}`, label]}
        />
        <Line
          type="monotone"
          dataKey="value"
          stroke={MUTED}
          strokeWidth={2}
          connectNulls
          isAnimationActive={false}
          dot={(props) => {
            const { cx, cy, payload } = props
            if (cx == null || cy == null || payload.value == null) return <g key={payload.id} />
            return <circle key={payload.id} cx={cx} cy={cy} r={payload.current ? 5 : 3.5} fill={payload.current ? ACCENT_FILL : CHALKDIM} />
          }}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}
