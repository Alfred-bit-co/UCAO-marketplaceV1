import { Footer } from "./footer";
import { Navbar } from "./navbar";
import { PhoneRequiredGate } from "./phone-required-gate";
import { ScrollToTopButton } from "./scroll-to-top-button";
import { SubscriptionGiftNotice } from "./subscription-gift-notice";
import { ThemeProvider } from "./theme-provider";

export function PageShell({
  children,
  fullFooter = false,
  showTopbar = false,
}: {
  children: React.ReactNode;
  fullFooter?: boolean;
  showTopbar?: boolean;
}) {
  return (
    <ThemeProvider>
      <Navbar showTopbar={showTopbar} />
      {children}
      <Footer full={fullFooter} />
      <ScrollToTopButton />
      <PhoneRequiredGate />
      <SubscriptionGiftNotice />
    </ThemeProvider>
  );
}