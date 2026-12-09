import { api, json, date } from './api.js';
export const loadStudents=()=>api('/admin/students');
export const loadChannelTeachers=()=>api('/admin/channel-teachers');
export const loadStudent=id=>api(`/admin/students/${id}`);
export const deleteStudent=(id,confirmEmail)=>json(`/admin/students/${id}`,'DELETE',{confirmEmail});
export const deleteTeacher=(email,confirmEmail)=>json(`/admin/teachers/${encodeURIComponent(email)}`,'DELETE',{confirmEmail});
export const saveCourse=(id,courseNumber)=>json(`/admin/students/${id}`,'PATCH',{courseNumber});
export const sendStudentNotification=(id,message)=>json(`/admin/students/${id}/notifications`,'POST',{message});
export const markNotificationRead=id=>json(`/notifications/${id}/read`,'PATCH',{});
export const formatDate=date;
export const loadData=()=>api('/data');
export const loadPosts=id=>api(`/channels/${id}/posts`);
export const saveInvite=payload=>json('/invites','POST',payload);
export const createChannel=async(_user,data)=>{const result=await json('/channels','POST',data);return result.id;};
export const updateChannel=(channel,data)=>json(`/channels/${channel.id}`,'PATCH',data);
export const removeChannel=channel=>api(`/channels/${channel.id}`,{method:'DELETE'});
export const joinChannel=(_uid,id)=>api(`/channels/${id}/join`,{method:'POST'});
export const leaveChannel=(_uid,id)=>api(`/channels/${id}/join`,{method:'DELETE'});
export async function createPost(_user,id,{text,image}) { const body=new FormData();body.set('text',text);if(image)body.set('image',image);return api(`/channels/${id}/posts`,{method:'POST',body}); }
export const createPoll=(id,poll)=>json(`/channels/${id}/polls`,'POST',poll);
export const votePoll=(postId,optionIndex)=>json(`/polls/${postId}/vote`,'POST',{optionIndex});
export const removePost=(_id,post)=>api(`/posts/${post.id}`,{method:'DELETE'});
export async function saveLecture(_user,payload,current){const {audio,pdf,...details}=payload;const result=current?await json(`/lectures/${current.id}`,'PUT',details):await json('/lectures','POST',details);const id=current?.id||result.id;for(const [kind,file] of [['audio',audio],['pdf',pdf]])if(file){const body=new FormData();body.set('file',file);await api(`/lectures/${id}/media/${kind}`,{method:'POST',body});}return id;}
export const removeLecture=item=>api(`/lectures/${item.id}`,{method:'DELETE'});
export const loadStudentGroups=()=>api('/admin/student-groups');
export const createStudentGroup=name=>json('/admin/student-groups','POST',{name});
export const loadUnassignedStudents=()=>api('/admin/student-groups/unassigned');
export const loadGroupStudents=id=>api(`/admin/student-groups/${id}/students`);
export const addStudentsToGroup=(id,studentIds)=>json(`/admin/student-groups/${id}/members`,'POST',{studentIds});
export const removeStudentFromGroup=(groupId,studentId)=>api(`/admin/student-groups/${groupId}/members/${studentId}`,{method:'DELETE'});
export const deleteStudentGroup=id=>api(`/admin/student-groups/${id}`,{method:'DELETE'});

export const addChannelMembers = (channelId, studentIds) => json(`/channels/${channelId}/members`, 'POST', { studentIds });
export const removeChannelMember = (channelId, studentId) => api(`/channels/${channelId}/members/${studentId}`, { method: 'DELETE' });
