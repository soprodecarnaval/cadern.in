import { Page } from "../../atoms/Page";
import { Link } from "react-router-dom";
import { useDocumentTitle } from "../../components/navigation/useDocumentTitle";

export function NotFoundPage() {
  useDocumentTitle("Página não encontrada");
  return (
    <Page className="mt-4">
      <h2>Página não encontrada</h2>
      <p>
        <Link to="/">Voltar para o início</Link>
      </p>
    </Page>
  );
}
