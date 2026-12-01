import type { User } from "firebase/auth";
import type { FormEvent } from "react";

import { Button } from "../../atoms/Button";
import { Input } from "../../atoms/Input";
import { TextArea } from "../../atoms/TextArea";
import { LandingFooter, LandingHeader } from "../landing/LandingPageView";
import type { ProfileTab } from "../account/ProfileModalView";

// A stand-in photo until the page has its own.
import caderninhos from "../../../assets/about/caderninhos-2026.webp";

import "../landing/LandingPage.css";
import "./AboutPage.css";

// There is no backend for messages: the form opens the visitor's email app
// with the message addressed here.
const CONTACT_EMAIL = "soprodecarnaval@gmail.com";

/** Who makes cadern.in, with a contact form. */
export function AboutPageView({
  currentUser,
  collabEnabled,
  inboxCount,
  onOpenUserModal,
  onSignOut,
}: {
  currentUser: User | null;
  collabEnabled: boolean;
  inboxCount: number;
  onOpenUserModal: (tab?: ProfileTab) => void;
  onSignOut: () => void;
}) {
  const sendMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const name = [field("firstName"), field("lastName")].filter(Boolean).join(" ");
    const subject = `Contato pelo cadern.in${name ? ` · ${name}` : ""}`;
    const body = `${field("message")}\n\n${name}\n${field("email")}`.trim();
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
      subject,
    )}&body=${encodeURIComponent(body)}`;
  };

  return (
    <div className="landing">
      <LandingHeader
        currentUser={currentUser}
        collabEnabled={collabEnabled}
        inboxCount={inboxCount}
        onOpenUserModal={onOpenUserModal}
        onSignOut={onSignOut}
      />
      <main className="landing-main">
        <div className="about">
          <div className="about-text">
            <h1 className="about-headline">
              Uma história que nasceu na rua (e no improviso!)
            </h1>
            <p>
              A história do caderninho está diretamente ligada à ocupação
              política das ruas que transformou o Carnaval de Belo Horizonte.
              Entre o fim de 2010 e o início de 2011, em meio aos
              protestos pelo direito à cidade, como a Praia da Estação e os atos
              do Fora Lacerda, os blocos e fanfarras surgiram como forma de
              resistência. Nesse cenário, os músicos precisaram inventar um
              jeito prático de levar dezenas de músicas para tocar sem ensaio,
              improvisando ganchos de cabide encaixados na espiral de bloquinhos
              de papel.
            </p>
            <p>
              Durante anos, o caderninho foi construído “a várias mãos”, em
              grupos de internet e vaquinhas entre amigos para imprimir poucas
              cópias na véspera dos cortejos. E foi dessa necessidade coletiva
              de formar novos músicos que nasceram marcas registradas, como o
              famoso “Pirata”, anotações de posição e digitação junto às
              notas que, desde que surgiram rabiscadas à mão num caderninho de
              trombone em 2017, permitiram que tanta gente começasse a tocar
              rápido e ocupasse a rua.
            </p>
            <p>
              O cadern.in carrega exatamente esse espírito: transformar o
              esforço de anos de fanfarras, blocos e arranjadores em uma
              ferramenta aberta para fanfarras de qualquer lugar.
            </p>
          </div>

          <section className="about-contact" aria-labelledby="fale-conosco">
            <h2 id="fale-conosco" className="landing-section-title">
              Fale conosco
            </h2>
            <form className="about-form" onSubmit={sendMessage}>
              <label className="about-field">
                <span className="visually-hidden">Nome</span>
                <Input name="firstName" autoComplete="given-name" placeholder="Nome" />
              </label>
              <label className="about-field">
                <span className="visually-hidden">Sobrenome</span>
                <Input name="lastName" autoComplete="family-name" placeholder="Sobrenome" />
              </label>
              <label className="about-field about-field-wide">
                <span className="visually-hidden">E-mail</span>
                <Input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="E-mail"
                />
              </label>
              <label className="about-field about-field-wide">
                <span className="visually-hidden">Mensagem</span>
                <TextArea
                  name="message"
                  rows={6}
                  required
                  placeholder="Mensagem"
                />
              </label>
              <Button type="submit" className="about-field-wide about-submit">
                Enviar
              </Button>
            </form>
          </section>

          <img
            src={caderninhos}
            alt="Caderninhos 2026 de trombone, presos com elástico, numa caixa"
            className="about-image"
            width={949}
            height={1265}
          />
        </div>
      </main>
      <LandingFooter
        currentUser={currentUser}
        collabEnabled={collabEnabled}
        onOpenUserModal={onOpenUserModal}
      />
    </div>
  );
}
