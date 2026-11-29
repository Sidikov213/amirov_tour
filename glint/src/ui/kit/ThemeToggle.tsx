import { Moon, Sun } from 'lucide-react';
import { useT } from '../../i18n';
import { IconButton, type IconButtonProps } from './Button';
import { useTheme } from './theme';

export type ThemeToggleProps = Omit<IconButtonProps, 'icon' | 'label' | 'onClick' | 'active'>;

/** Sun/moon icon button switching between the dark (default) and light themes. */
export function ThemeToggle(props: ThemeToggleProps) {
  const t = useT();
  const [theme, setTheme] = useTheme();
  const light = theme === 'light';
  return (
    <IconButton
      {...props}
      icon={light ? <Moon size={16} /> : <Sun size={16} />}
      label={light ? t('common.switchToDark') : t('common.switchToLight')}
      onClick={() => setTheme(light ? 'dark' : 'light')}
    />
  );
}
