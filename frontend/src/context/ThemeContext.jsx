import React, { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [fontSize, setFontSize] = useState(() => localStorage.getItem('nexus_font_size') || 'md');
  const [reducedMotion, setReducedMotion] = useState(() => localStorage.getItem('nexus_reduced_motion') === 'true');

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
    root.classList.remove('font-size-sm', 'font-size-md', 'font-size-lg');
    root.classList.add(`font-size-${fontSize}`);
    root.classList.toggle('reduced-motion', reducedMotion);
    localStorage.setItem('nexus_theme', 'light');
    localStorage.setItem('nexus_font_size', fontSize);
    localStorage.setItem('nexus_reduced_motion', String(reducedMotion));
  }, [fontSize, reducedMotion]);

  return (
    <ThemeContext.Provider
      value={{
        theme: 'light',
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
