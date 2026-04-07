import React, { createContext, useContext, useState } from 'react';
import { useColorScheme } from 'react-native';
import { light, dark, Theme } from '../theme';

interface ThemeCtxValue {
  theme: Theme;
  isDark: boolean;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeCtxValue>({
  theme: light,
  isDark: false,
  toggle: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const scheme = useColorScheme();
  const [isDark, setIsDark] = useState(scheme === 'dark');
  return (
    <ThemeContext.Provider value={{
      theme: isDark ? dark : light,
      isDark,
      toggle: () => setIsDark(v => !v),
    }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
