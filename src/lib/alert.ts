import { Alert as NativeAlert, type AlertButton, Platform } from 'react-native';

/**
 * Drop-in for React Native's Alert.alert that also works in a web browser,
 * where React Native's version does nothing. On web, one button shows a plain
 * browser alert; two buttons (cancel + an action) show a browser OK/Cancel box.
 */
function alert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (Platform.OS !== 'web') {
    NativeAlert.alert(title, message, buttons);
    return;
  }
  const text = message ? `${title}\n\n${message}` : title;
  const actions = (buttons ?? []).filter((b) => b.style !== 'cancel');
  const cancel = (buttons ?? []).find((b) => b.style === 'cancel');
  if (!cancel || actions.length === 0) {
    window.alert(text);
    actions[0]?.onPress?.();
    return;
  }
  if (window.confirm(text)) actions[actions.length - 1].onPress?.();
  else cancel.onPress?.();
}

export const Alert = { alert };
