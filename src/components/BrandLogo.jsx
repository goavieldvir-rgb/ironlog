import React from 'react'
import { brandLogoFor } from '../lib/brand.js'
import { useTheme } from '../lib/themeMode.js'

// The coach's logo for the theme on screen (Coach settings → Your look).
export default function BrandLogo({ brand, className }) {
  const theme = useTheme()
  const src = brandLogoFor(brand, theme)
  return src ? <img src={src} alt="" className={className} /> : null
}
