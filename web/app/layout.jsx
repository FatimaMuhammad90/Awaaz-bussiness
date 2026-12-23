import './globals.css';

export const metadata = { title: 'Awaaz Business', icons: { icon: 'data:,' } };
export const viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }) {
  // lang and dir are changed in the browser when the user picks a language.
  return (
    <html lang="ur" dir="rtl" suppressHydrationWarning>
      <body><div id="root">{children}</div></body>
    </html>
  );
}
