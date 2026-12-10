export const questions = {
  all: ['Full network', ['DISCLOSED_COI','AFFILIATED_WITH','AUTHORED','funding']],
  authorLinks:['Author connections',['AUTHORED','AFFILIATED_WITH','DISCLOSED_COI']],
  paperLinks:['Paper connections',['AUTHORED','funding','DISCLOSED_COI']],
  orgLinks:['Organizations',['AFFILIATED_WITH','funding','DISCLOSED_COI']],
  authorship: ['Authorship', ['AUTHORED']],
  conflicts: ['Disclosed COI', ['DISCLOSED_COI']],
  affiliations: ['Affiliations', ['AFFILIATED_WITH']],
  funding: ['Funding', ['funding']],
  coauthors: ['Co-authorship', ['AUTHORED']],
  collaborators: ['Co-authorship + COI', ['DISCLOSED_COI','AUTHORED']]
};
