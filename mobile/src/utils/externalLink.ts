import { Alert, Linking } from 'react-native';
import { validateHttpsUrl } from '../services/indiaEventsService';

export { validateHttpsUrl };

export interface OpenExternalLinkResult {
  opened: boolean;
  reason?: 'invalid_url' | 'cancelled' | 'unsupported' | 'error';
  url?: string;
}

export interface OpenExternalLinkOptions {
  title?: string;
  eventName?: string;
  requireConfirmation?: boolean;
}

/**
 * Safely opens a verified HTTPS URL in the device browser with confirmation.
 */
export async function openExternalUrl(
  rawUrl: unknown,
  options: OpenExternalLinkOptions = {}
): Promise<OpenExternalLinkResult> {
  const safeUrl = validateHttpsUrl(rawUrl);
  if (!safeUrl) {
    Alert.alert(
      'Invalid Link',
      'This event does not have a valid, secure HTTPS website link.'
    );
    return { opened: false, reason: 'invalid_url' };
  }

  const performOpen = async (): Promise<OpenExternalLinkResult> => {
    try {
      const supported = await Linking.canOpenURL(safeUrl);
      if (!supported) {
        Alert.alert(
          'Unable to Open Link',
          'No compatible browser was found on this device to open the official website.'
        );
        return { opened: false, reason: 'unsupported', url: safeUrl };
      }
      await Linking.openURL(safeUrl);
      return { opened: true, url: safeUrl };
    } catch {
      Alert.alert(
        'Could Not Open Website',
        'Something went wrong while opening the external registration page. Please try again.'
      );
      return { opened: false, reason: 'error', url: safeUrl };
    }
  };

  if (options.requireConfirmation === false) {
    return performOpen();
  }

  let hostname = safeUrl;
  try {
    hostname = new URL(safeUrl).hostname.replace(/^www\./i, '');
  } catch {
    // Keep full URL if parsing fails (already validated above)
  }

  const heading = options.title || 'Leaving RunWars';
  const contextLine = options.eventName
    ? `You are about to open the official external page for "${options.eventName}" (${hostname}).`
    : `You are about to open an external website (${hostname}) in your browser.`;

  return new Promise<OpenExternalLinkResult>((resolve) => {
    Alert.alert(heading, `${contextLine}\n\nRegistration and availability are managed externally.`, [
      {
        text: 'Cancel',
        style: 'cancel',
        onPress: () => resolve({ opened: false, reason: 'cancelled', url: safeUrl }),
      },
      {
        text: 'Continue',
        onPress: () => {
          performOpen().then(resolve);
        },
      },
    ]);
  });
}
