// About placeholder. The header is configured in the root layout. The method link is real (P7.12).
import { PlaceholderLink, StackPlaceholder } from '../components/navigation/PlaceholderScreen';

export default function AboutScreen() {
  return (
    <StackPlaceholder id="about" title="About">
      <PlaceholderLink href="/method" label="How Sarvis rates companies" testID="about-method" />
    </StackPlaceholder>
  );
}
