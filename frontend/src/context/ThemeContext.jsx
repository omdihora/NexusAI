import React, { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [fontSize, setFontSize] = useState(() => localStorage.getItem('nexus_font_size') || 'md');
  const [reducedMotion, setReducedMotion] = useState(() => localStorage.getItem('nexus_reduced_motion') === 'true');

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
    root.classList.remove('font-size-sm', 'font-size-md', 'font-size-lg');
    root.classList.add(`font-size-${fontSize}`);
    root.classList.toggle('reduced-motion', reducedMotion);
    localStorage.setItem('nexus_theme', 'obsidian-aurora');
    localStorage.setItem('nexus_font_size', fontSize);
    localStorage.setItem('nexus_reduced_motion', String(reducedMotion));
  }, [fontSize, reducedMotion]);

  return (
    <ThemeContext.Provider
      value={{
        theme: 'obsidian-aurora',
        setTheme: () => {},
        toggleTheme: () => {},
        fontSize,
        setFontSize,
        reducedMotion,
        setReducedMotion,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
