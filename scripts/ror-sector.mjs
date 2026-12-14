// Brand mentions suggest a family, never a specific subsidiary.
export const families = new Map(
  Object.entries({
    pfizer: "01xdqrp08",
    "pfizer inc": "01xdqrp08",
    novartis: "02f9zrr09",
    "johnson johnson": "03qd7mz70",
    "johnson and johnson": "03qd7mz70",
    glaxosmithkline: "01xsqw823",
    gsk: "01xsqw823",
    astrazeneca: "04r9x1a08",
    "boehringer ingelheim": "00q32j219",
    "philip morris international": "005rxfw29",
    juul: "023nn3g71",
  }).map(([k, id]) => [k, "https://ror.org/" + id]),
);
export const sectors = {
  "01xdqrp08": [
    "Biopharmaceuticals",
    "https://investors.pfizer.com/Investors/Why-Invest/default.aspx",
  ],
  "005rxfw29": ["Tobacco", "https://www.pmi.com/faq-section/smoking-and-cigarettes"],
};
