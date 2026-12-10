import {buildInstitutionOptions} from './institutionSearch.js';

self.onmessage = ({data}) => self.postMessage(buildInstitutionOptions(data));
