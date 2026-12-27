import { Alert, Platform } from "react-native";

// React Native Web's Alert.alert does nothing, which made backend errors
// invisible on the computer. Fall back to the browser's own alert box there.
export function showAlert(title: string, message: string): void {
  if (Platform.OS === "web") {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

export function showRestructureError(error: unknown): void {
  showAlert("Could not re-structure", error instanceof Error ? error.message : String(error));
}

// Ask before something that can't be undone. Resolves true only on a clear yes.
export function confirmDestructive(title: string, message: string, action: string): Promise<boolean> {
  if (Platform.OS === "web") {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: action, style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
