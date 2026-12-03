import { Input } from "../../../atoms/Input";
import { Form } from "react-bootstrap";

import searchIcon from "../../../../assets/brand/search.svg";
import "./SearchBar.css";

/**
 * Montar's search box: the icon and the field. Montar searches its
 * collection with it; a songbook's edit screen, the project scores it can add.
 */
export function SearchField({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <Form className="d-flex" onSubmit={(e) => e.preventDefault()}>
      <div className="search-field">
        <img src={searchIcon} alt="" className="search-field-icon" />
        <Form.Control as={Input}
          type="search"
          placeholder="Procurar por título, arranjo ou tags"
          aria-label="Search"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </Form>
  );
}
