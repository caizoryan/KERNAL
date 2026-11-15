// Access, with nothing from the platform: what a caller may do with a Document.
//
//   access({ owner, role, link, signedIn, apiKey }) → { view, edit, addPeople, removePeople,
//                                                       setLinkAccess, handOver, delete }  (booleans)
//
//   owner     the caller is the Document's Owner
//   role      the caller's Role on it: "view", "edit" or null
//   link      the Document's link access: "off", "view" or "edit"
//   signedIn  the caller has an Account (a link may be opened without one)
//   apiKey    the caller came with an API key (an agent): it may view and edit what its Account may,
//             never share, change link access, hand over or delete, and never gains access by a link.

const NOTHING = { view: false, edit: false, addPeople: false, removePeople: false, setLinkAccess: false, handOver: false, delete: false };

export function access({ owner = false, role = null, link = "off", signedIn = false, apiKey = false }) {
	const can = { ...NOTHING };
	if (owner) Object.assign(can, { view: true, edit: true, addPeople: true, removePeople: true, setLinkAccess: true, handOver: true, delete: true });
	else if (role === "edit") Object.assign(can, { view: true, edit: true, addPeople: true });
	else if (role === "view") can.view = true;

	// Link access: viewing for anyone, editing only for someone signed in; never by API key.
	if (!apiKey) {
		if (link === "view" || link === "edit") can.view = true;
		if (link === "edit" && signedIn) can.edit = true;
	}

	if (apiKey) Object.assign(can, { addPeople: false, removePeople: false, setLinkAccess: false, handOver: false, delete: false });
	return can;
}
