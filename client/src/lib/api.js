let csrfToken='';

export async function request(path,options={}){
 const method=(options.method||'GET').toUpperCase();
 const headers={...(options.headers||{})};
 if(options.body && !(options.body instanceof FormData))headers['Content-Type']='application/json';
 if(!['GET','HEAD','OPTIONS'].includes(method) && csrfToken)headers['X-CSRF-Token']=csrfToken;
 const response=await fetch(`/api${path}`,{...options,method,headers,credentials:'include',body:options.body instanceof FormData?options.body:options.body?JSON.stringify(options.body):undefined});
 const data=await response.json().catch(()=>({}));
 if(data.csrfToken)csrfToken=data.csrfToken;
 if(!response.ok){const error=new Error(data.error||`Request failed (${response.status})`);error.status=response.status;throw error;}
 return data;
}

export async function initializeCsrf(){const data=await request('/auth/csrf');csrfToken=data.csrfToken;return data;}
