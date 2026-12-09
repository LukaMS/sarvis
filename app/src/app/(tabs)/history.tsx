// History tab placeholder. Signed out, it asks the user to sign in (P1.20).
import { SignInPrompt } from '../../components/navigation/SignInPrompt';
import { TabPlaceholder } from '../../components/navigation/PlaceholderScreen';
import { useAuth } from '../../lib/auth/AuthProvider';

export default function HistoryScreen() {
  const { session } = useAuth();
  return (
    <TabPlaceholder id="history" title="History">
      {session ? null : (
        <SignInPrompt
          id="history"
          message="Your scanned receipts and purchases are saved to your account."
        />
      )}
    </TabPlaceholder>
  );
}
