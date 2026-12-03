import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { AuthError, requestLoginCode, verifyLoginCode, verifyPasswordLogin } from "@/lib/auth-core";
import { acceptInvitation, createInvitation, findPendingInvitation, newInvitationLink } from "@/lib/invitations";
import { outbox } from "@/lib/messaging";
import { ForbiddenError, loadRestaurantContext, requireRestaurantContext } from "@/lib/permissions";
import {
  ValidationError,
  createPosition,
  createRestaurant,
  createSection,
  deleteSection,
  getRestaurantStructure,
  listRestaurantsForUser,
  listTeam,
  updatePosition,
  updateRestaurantSettings,
  updateTeamMember,
} from "@/lib/restaurants";
import { inviteAndAccept, sectionByName, setupOwner, tokenFromUrl } from "./helpers";

describe("création d'un restaurant", () => {
  it("ajoute les sections et les postes par défaut", async () => {
    const { ownerCtx } = await setupOwner();
    const s = await getRestaurantStructure(ownerCtx);
    expect(s.sections.map((x) => x.name)).toEqual(["Salle", "Bar", "Cuisine"]);
    const all = s.sections.flatMap((x) => x.positions.map((p) => p.name));
    for (const p of ["Serveur", "Barman", "Aide-bar", "Hôtesse", "Commis", "Cuisinier", "Chef", "Sous-chef", "Plongeur"]) {
      expect(all).toContain(p);
    }
  });

  it("seul le propriétaire ajoute un restaurant", async () => {
    const { org, ownerCtx, restaurant } = await setupOwner();
    const manager = await inviteAndAccept(ownerCtx, { name: "Gérant", email: "gerant@test.ca", role: "MANAGER" });
    await expect(createRestaurant(manager.userId, org.id, "Autre")).rejects.toBeInstanceOf(ForbiddenError);
    expect(restaurant.name).toBe("Bâtiment B");
  });
});

describe("rôles et sections", () => {
  it("le chef gère seulement la cuisine", async () => {
    const { ownerCtx, restaurant } = await setupOwner();
    const cuisine = await sectionByName(restaurant.id, "Cuisine");
    const salle = await sectionByName(restaurant.id, "Salle");
    const chef = await inviteAndAccept(ownerCtx, {
      name: "Chef",
      email: "chef@test.ca",
      role: "SECTION_LEAD",
      sectionIds: [cuisine.id],
    });

    const created = await createPosition(chef, { sectionId: cuisine.id, name: "Garde-manger" });
    expect(created.name).toBe("Garde-manger");
    await expect(createPosition(chef, { sectionId: salle.id, name: "Sommelier" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createSection(chef, { name: "Terrasse" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateRestaurantSettings(chef, { timeStepMinutes: 5 })).rejects.toBeInstanceOf(ForbiddenError);

    const structure = await getRestaurantStructure(chef);
    expect(structure.sections.find((s) => s.id === cuisine.id)?.canManage).toBe(true);
    expect(structure.sections.find((s) => s.id === salle.id)?.canManage).toBe(false);
  });

  it("le chef invite des employés de cuisine, pas de salle ni de gérant", async () => {
    const { ownerCtx, restaurant } = await setupOwner();
    const cuisine = await sectionByName(restaurant.id, "Cuisine");
    const salle = await sectionByName(restaurant.id, "Salle");
    const chef = await inviteAndAccept(ownerCtx, { name: "Chef", email: "chef@test.ca", role: "SECTION_LEAD", sectionIds: [cuisine.id] });
    const plongeur = cuisine.positions.find((p) => p.name === "Plongeur")!;
    const serveur = salle.positions.find((p) => p.name === "Serveur")!;

    await expect(createInvitation(chef, { name: "Plongeur", phone: "514 555-0001", role: "EMPLOYEE", positionIds: [plongeur.id] })).resolves.toBeTruthy();
    await expect(createInvitation(chef, { name: "Serveur", phone: "514 555-0002", role: "EMPLOYEE", positionIds: [serveur.id] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createInvitation(chef, { name: "G", email: "g@test.ca", role: "MANAGER" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("le gérant ne peut pas inviter un autre gérant, le propriétaire oui", async () => {
    const { ownerCtx } = await setupOwner();
    const manager = await inviteAndAccept(ownerCtx, { name: "Gérant", email: "gerant@test.ca", role: "MANAGER" });
    await expect(createInvitation(manager, { name: "G2", email: "g2@test.ca", role: "MANAGER" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createInvitation(ownerCtx, { name: "G2", email: "g2@test.ca", role: "MANAGER" })).resolves.toBeTruthy();
  });

  it("un employé n'a pas accès aux écrans de gestion", async () => {
    const { ownerCtx, restaurant } = await setupOwner();
    const salle = await sectionByName(restaurant.id, "Salle");
    const emp = await inviteAndAccept(ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE", positionIds: [salle.positions[0].id] });
    await expect(createPosition(emp, { sectionId: salle.id, name: "X" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createInvitation(emp, { name: "Y", email: "y@test.ca", role: "EMPLOYEE" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("une personne d'une autre organisation n'a aucun accès", async () => {
    const { restaurant } = await setupOwner();
    const stranger = await db.user.create({ data: { name: "Autre", email: "autre@test.ca" } });
    expect(await loadRestaurantContext(stranger.id, restaurant.id)).toBeNull();
  });
});

describe("invitations", () => {
  it("envoie le lien par courriel et par texto", async () => {
    const { ownerCtx } = await setupOwner();
    const { url } = await createInvitation(ownerCtx, { name: "Julie", email: "Julie@Test.ca", phone: "(514) 555-1234", role: "EMPLOYEE" });
    expect(url).toMatch(/^https:\/\/horaires\.test\/invitation\//);
    expect(outbox.emails).toHaveLength(1);
    expect(outbox.emails[0].to).toBe("julie@test.ca");
    expect(outbox.sms[0].to).toBe("+15145551234");
    expect(outbox.sms[0].body).toContain(url);
  });

  it("dit au gérant ce qui est parti", async () => {
    const { ownerCtx } = await setupOwner();
    const { delivery } = await createInvitation(ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE" });
    expect(delivery.sent).toBe(true);
    expect(delivery.summary).toContain("julie@test.ca");
  });

  it("donne un nouveau lien à copier et désactive l'ancien", async () => {
    const { ownerCtx } = await setupOwner();
    const { invitation, url } = await createInvitation(ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE" });
    const sentBefore = outbox.emails.length;
    const fresh = await newInvitationLink(ownerCtx, invitation.id);
    expect(fresh.name).toBe("Julie");
    expect(outbox.emails.length).toBe(sentBefore);
    expect(await findPendingInvitation(tokenFromUrl(url))).toBeNull();
    expect(await findPendingInvitation(tokenFromUrl(fresh.url))).not.toBeNull();
    await acceptInvitation(tokenFromUrl(fresh.url), { password: "motdepasse1" });
  });

  it("exige un courriel ou un cellulaire valide", async () => {
    const { ownerCtx } = await setupOwner();
    await expect(createInvitation(ownerCtx, { name: "X", role: "EMPLOYEE" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createInvitation(ownerCtx, { name: "X", phone: "123", role: "EMPLOYEE" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("ne s'utilise qu'une fois", async () => {
    const { ownerCtx } = await setupOwner();
    const { url } = await createInvitation(ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE" });
    await acceptInvitation(tokenFromUrl(url), { password: "motdepasse1" });
    await expect(acceptInvitation(tokenFromUrl(url), { password: "motdepasse1" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("un employé peut travailler dans deux restaurants avec un taux différent", async () => {
    const { owner, org, ownerCtx } = await setupOwner();
    const r2 = await createRestaurant(owner.id, org.id, "Sève et Boucane");
    const ctx2 = await requireRestaurantContext(owner.id, r2.id);

    const julie = await inviteAndAccept(ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE", hourlyRateCents: 1500 });
    const { url } = await createInvitation(ctx2, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE", hourlyRateCents: 1700 });
    await expect(acceptInvitation(tokenFromUrl(url), { password: "x" })).rejects.toBeInstanceOf(ValidationError);
    await acceptInvitation(tokenFromUrl(url), { existingUserId: julie.userId });

    const { rows } = await listRestaurantsForUser(julie.userId);
    expect(rows.map((r) => r.name).sort()).toEqual(["Bâtiment B", "Sève et Boucane"]);
    const team2 = await listTeam(ctx2);
    expect(team2.find((m) => m.userId === julie.userId)?.hourlyRateCents).toBe(1700);
    expect(await db.membership.count({ where: { userId: julie.userId } })).toBe(1);
  });
});

describe("équipe et taux horaires", () => {
  it("le chef voit le taux de ses cuisiniers mais pas celui des serveurs", async () => {
    const { ownerCtx, restaurant } = await setupOwner();
    const cuisine = await sectionByName(restaurant.id, "Cuisine");
    const salle = await sectionByName(restaurant.id, "Salle");
    const chef = await inviteAndAccept(ownerCtx, { name: "Chef", email: "chef@test.ca", role: "SECTION_LEAD", sectionIds: [cuisine.id] });
    await inviteAndAccept(ownerCtx, { name: "Cuisinier", email: "c@test.ca", role: "EMPLOYEE", positionIds: [cuisine.positions[0].id], hourlyRateCents: 2100 });
    await inviteAndAccept(ownerCtx, { name: "Serveur", email: "s@test.ca", role: "EMPLOYEE", positionIds: [salle.positions[0].id], hourlyRateCents: 1425 });

    const team = await listTeam(chef);
    expect(team.find((m) => m.name === "Cuisinier")?.hourlyRateCents).toBe(2100);
    expect(team.find((m) => m.name === "Serveur")?.hourlyRateCents).toBeUndefined();

    const serveur = team.find((m) => m.name === "Serveur")!;
    await expect(updateTeamMember(chef, serveur.accessId, { hourlyRateCents: 2000 })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("le gérant change les postes et le taux d'un employé", async () => {
    const { ownerCtx, restaurant } = await setupOwner();
    const salle = await sectionByName(restaurant.id, "Salle");
    const bar = await sectionByName(restaurant.id, "Bar");
    const emp = await inviteAndAccept(ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE", positionIds: [salle.positions[0].id] });
    const access = (await listTeam(ownerCtx)).find((m) => m.userId === emp.userId)!;
    await updateTeamMember(ownerCtx, access.accessId, { positionIds: [salle.positions[0].id, bar.positions[0].id], hourlyRateCents: 1550 });
    const after = (await listTeam(ownerCtx)).find((m) => m.userId === emp.userId)!;
    expect(after.positions).toHaveLength(2);
    expect(after.hourlyRateCents).toBe(1550);
  });
});

describe("réglages, sections et postes", () => {
  it("accepte seulement des pas de 5, 15 ou 60 minutes", async () => {
    const { ownerCtx } = await setupOwner();
    await expect(updateRestaurantSettings(ownerCtx, { timeStepMinutes: 10 })).rejects.toBeInstanceOf(ValidationError);
    const r = await updateRestaurantSettings(ownerCtx, {
      timeStepMinutes: 5,
      showEndTime: false,
      employeeVisibility: "RESTAURANT",
      replacementApproval: false,
    });
    expect(r).toMatchObject({ timeStepMinutes: 5, showEndTime: false, employeeVisibility: "RESTAURANT", replacementApproval: false });
  });

  it("l'approbation des remplacements est activée par défaut", async () => {
    const { restaurant } = await setupOwner();
    expect(restaurant.replacementApproval).toBe(true);
  });

  it("renomme, déplace et archive un poste; refuse les doublons", async () => {
    const { ownerCtx, restaurant } = await setupOwner();
    const salle = await sectionByName(restaurant.id, "Salle");
    const bar = await sectionByName(restaurant.id, "Bar");
    const hotesse = salle.positions.find((p) => p.name === "Hôtesse")!;
    const moved = await updatePosition(ownerCtx, hotesse.id, { name: "Accueil", sectionId: bar.id, archived: true });
    expect(moved).toMatchObject({ name: "Accueil", sectionId: bar.id, archived: true });
    await expect(createPosition(ownerCtx, { sectionId: salle.id, name: "Serveur" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("ne supprime pas une section qui a encore des postes", async () => {
    const { ownerCtx, restaurant } = await setupOwner();
    const salle = await sectionByName(restaurant.id, "Salle");
    await expect(deleteSection(ownerCtx, salle.id)).rejects.toBeInstanceOf(ValidationError);
    const terrasse = await createSection(ownerCtx, { name: "Terrasse" });
    await deleteSection(ownerCtx, terrasse.id);
    expect(await db.section.findUnique({ where: { id: terrasse.id } })).toBeNull();
  });
});

describe("connexion", () => {
  it("par mot de passe", async () => {
    await setupOwner();
    await expect(verifyPasswordLogin("proprio@test.ca", "motdepasse1")).resolves.toMatchObject({ name: "Mathieu" });
    await expect(verifyPasswordLogin("proprio@test.ca", "mauvais")).rejects.toBeInstanceOf(AuthError);
  });

  it("par code texto, une seule fois", async () => {
    const { ownerCtx } = await setupOwner();
    await inviteAndAccept(ownerCtx, { name: "Julie", phone: "514 555-1234", role: "EMPLOYEE" });
    await requestLoginCode("+15145551234");
    const code = outbox.sms.at(-1)!.body.match(/(\d{6})/)![1];
    await expect(verifyLoginCode("+15145551234", "000000" === code ? "111111" : "000000")).rejects.toBeInstanceOf(AuthError);
    await expect(verifyLoginCode("+15145551234", code)).resolves.toMatchObject({ name: "Julie" });
    await expect(verifyLoginCode("+15145551234", code)).rejects.toBeInstanceOf(AuthError);
  });

  it("n'envoie rien à un numéro inconnu", async () => {
    await requestLoginCode("+15145559999");
    expect(outbox.sms).toHaveLength(0);
  });
});

describe("inscription publique", () => {
  it("n'est ouverte que pour le premier compte, sauf si on l'ouvre exprès", async () => {
    const { signupOpen } = await import("@/lib/restaurants");
    const { setupOwner } = await import("./helpers");
    expect(await signupOpen()).toBe(true);
    await setupOwner();
    expect(await signupOpen()).toBe(false);
    process.env.INSCRIPTION_OUVERTE = "oui";
    expect(await signupOpen()).toBe(true);
    delete process.env.INSCRIPTION_OUVERTE;
  });
});
