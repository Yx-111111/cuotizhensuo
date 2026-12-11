/* ============================================================
   思维导图 · data/mindmap.js
   第一张：法学 · 法条部分 · 中华人民共和国教育法
   节点结构：{id, text, chapter?, note?, collapsed?, children[]}
   站点里的增删改只写 localStorage / 服务端 mindmap-state.json，
   不会改这个默认文件；点“恢复默认”才回到这里的内容。
   ============================================================ */
window.JY_MINDMAP = {
  version: 1,
  updated: '2026-12-11',
  maps: [
    {
      id: 'edu-law',
      title: '中华人民共和国教育法',
      short: '教育法',
      subject: '法学 · 法条部分',
      desc: '按章拆成 10 章，可逐级展开',
      root: {
        id: 'edu-law-root',
        text: '中华人民共和国教育法',
        note: '1995 年施行 · 2021 年修正',
        children: [
          {
            id: 'c1', chapter: '第一章', text: '总则', note: '第 1–16 条',
            children: [
              { id: 'c1-1', text: '地位：教育母法、教育宪法、教育根本法、教育基本法 → 教育要优先发展', children: [] },
              {
                id: 'c1-2', text: '立法目的：发、高、进', children: [
                  { id: 'c1-2-1', text: '发：发展教育事业', children: [] },
                  { id: 'c1-2-2', text: '高：提高全民族素质', children: [] },
                  { id: 'c1-2-3', text: '进：促进社会主义物质文明和精神文明建设', children: [] }
                ]
              },
              { id: 'c1-3', text: '决定性意义：素质、发展、活力、兴', children: [] },
              { id: 'c1-4', text: '教育的内容：爱国主义、集体主义、中国特色社会主义', children: [] },
              { id: 'c1-5', text: '继承和弘扬：革、优、社', children: [] },
              { id: 'c1-6', text: '教育符合国家利益：教育与宗教相分离', children: [] },
              { id: 'c1-7', text: '教学：国家通用语言文字', children: [] },
              { id: 'c1-8', text: '管理：分级管理、分工负责', children: [] }
            ]
          },
          {
            id: 'c2', chapter: '第二章', text: '教育的基本制度',
            children: [
              { id: 'c2-1', text: '学校教育制度：学前教育、初等教育、中等教育、高等教育', children: [] },
              {
                id: 'c2-2', text: '其他', children: [
                  { id: 'c2-2-1', text: '国家教育考试制度', children: [] },
                  { id: 'c2-2-2', text: '职业教育制度和继续教育制度', children: [] },
                  { id: 'c2-2-3', text: '学业证书制度', children: [] },
                  { id: 'c2-2-4', text: '学位制度', children: [] },
                  { id: 'c2-2-5', text: '督导制度、评估制度', children: [] }
                ]
              }
            ]
          },
          {
            id: 'c3', chapter: '第三章', text: '学校和其他教育机构',
            children: [
              {
                id: 'c3-1', text: '办学条件：有人、有物、有钱、有制度', children: [
                  { id: 'c3-1-1', text: '有人：有合格的教师', children: [] },
                  { id: 'c3-1-2', text: '有物：有符合规定标准的教学场所及设施、设备', children: [] },
                  { id: 'c3-1-3', text: '有钱：有必备的办学资金和稳定的经费来源', children: [] },
                  { id: 'c3-1-4', text: '有制度：有组织机构和章程', children: [] }
                ]
              },
              { id: 'c3-2', text: '办学程序：依照国家规定办理审核、批准、注册或者备案手续', children: [] }
            ]
          },
          {
            id: 'c4', chapter: '第四章', text: '教师和其他教育工作者',
            children: [
              {
                id: 'c4-1', text: '国家实行教师资格、职务、聘任制度', children: [
                  { id: 'c4-1-1', text: '教师资格制度', children: [] },
                  { id: 'c4-1-2', text: '教师职务制度', children: [] },
                  { id: 'c4-1-3', text: '教师聘任制度', children: [] }
                ]
              }
            ]
          },
          {
            id: 'c5', chapter: '第五章', text: '受教育者',
            children: [
              {
                id: 'c5-1', text: '权利', children: [
                  { id: 'c5-1-1', text: '参加教育教学活动、使用教育教学设施', children: [] },
                  { id: 'c5-1-2', text: '奖、助、贷学金', children: [] },
                  { id: 'c5-1-3', text: '获得公正评价、学业和学位证书', children: [] },
                  { id: 'c5-1-4', text: '对学校处分提申诉，对侵犯人身权、财产权提申诉或诉讼', children: [] }
                ]
              },
              {
                id: 'c5-2', text: '义务：三遵守、一努力', children: [
                  { id: 'c5-2-1', text: '遵守法律、法规', children: [] },
                  { id: 'c5-2-2', text: '遵守学生行为规范', children: [] },
                  { id: 'c5-2-3', text: '遵守学校管理制度', children: [] },
                  { id: 'c5-2-4', text: '努力学习，完成规定的学习任务', children: [] }
                ]
              }
            ]
          },
          {
            id: 'c6', chapter: '第六章', text: '教育与社会',
            children: [
              { id: 'c6-1', text: '图书馆、博物馆等社会公共文化体育设施对教师、学生实行优待', children: [] }
            ]
          },
          {
            id: 'c7', chapter: '第七章', text: '教育投入与条件保障',
            children: [
              { id: 'c7-1', text: '义务教育专项资金 → 重点扶持边远贫困地区、少数民族地区', children: [] },
              { id: 'c7-2', text: '勤工俭学、社会服务、校办产业 → 不影响正常教育教学', children: [] }
            ]
          },
          {
            id: 'c8', chapter: '第八章', text: '教育对外交流与合作',
            children: [
              { id: 'c8-1', text: '国家鼓励开展教育对外交流与合作', children: [] },
              { id: 'c8-2', text: '依法开展中外合作办学、引进优质教育资源', children: [] }
            ]
          },
          {
            id: 'c9', chapter: '第九章', text: '法律责任',
            children: [
              { id: 'c9-1', text: '民事法律责任 → 侵占学校场地、校舍、其他财产', children: [] },
              {
                id: 'c9-2', text: '行政法律责任', children: [
                  { id: 'c9-2-1', text: '不按预算核拨经费', children: [] },
                  { id: 'c9-2-2', text: '违反规定办学校', children: [] },
                  { id: 'c9-2-3', text: '违反规定收取学生费用', children: [] },
                  { id: 'c9-2-4', text: '滥用职权、玩忽职守、徇私舞弊等职责职务相关', children: [] }
                ]
              },
              {
                id: 'c9-3', text: '刑事法律责任', children: [
                  { id: 'c9-3-1', text: '明知校舍设施有危险，造成重大财产损失、人员伤亡', children: [] },
                  { id: 'c9-3-2', text: '违反刑法、构成犯罪', children: [] }
                ]
              }
            ]
          },
          {
            id: 'c10', chapter: '第十章', text: '附则',
            children: [
              { id: 'c10-1', text: '军事学校教育由中央军事委员会规定', children: [] },
              { id: 'c10-2', text: '宗教学校教育由国务院规定', children: [] },
              { id: 'c10-3', text: '境外组织和个人境内办学、合作办学的办法由国务院规定', children: [] },
              { id: 'c10-4', text: '本法自 1995 年 9 月 1 日起施行', children: [] }
            ]
          }
        ]
      }
    }
  ]
};
