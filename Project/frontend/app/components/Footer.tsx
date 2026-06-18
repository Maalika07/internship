export default function Footer() {
  return (
    <footer className="w-full py-8 mt-12">
      <div className="app-container text-center text-neutral-400 text-sm">
        <div className="mb-3">Made with ❤️ for smarter airports</div>
        <div>© {new Date().getFullYear()} UGOCC — All rights reserved</div>
      </div>
    </footer>
  );
}
