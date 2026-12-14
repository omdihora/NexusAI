import React, { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => localStorage.getItem('nexus_theme') || 'dark');
  const [fontSize, setFontSize] = useState(() => localStorage.getItem('nexus_font_size') || 'md');
  const [reducedMotion, setReducedMotion] = useState(() => localStorage.getItem('nexus_reduced_motion') === 'true');

  useEffect(() => {
    const root = document.documentElement;
    const resolved =
      theme === 'system'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : theme;
    root.classList.toggle('dark', resolved === 'dark');
    root.classList.remove('font-size-sm', 'font-size-md', 'font-size-lg');
    root.classList.add(`font-size-${fontSize}`);
    root.classList.toggle('reduced-motion', reducedMotion);
    localStorage.setItem('nexus_theme', theme);
    localStorage.setItem('nexus_font_size', fontSize);
    localStorage.setItem('nexus_reduced_motion', String(reducedMotion));
  }, [theme, fontSize, reducedMotion]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider
      value={{ theme, setTheme, toggleTheme, fontSize, setFontSize, reducedMotion, setReducedMotion }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
